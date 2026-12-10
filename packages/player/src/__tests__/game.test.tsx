import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BrowserStorageAdapter, createInitialMeta, MemoryStorageAdapter, migrateBundle, type KeyValueStorageLike } from "@branchcut/core";
import { BranchCutGame } from "../BranchCutGame.js";

function loadDemoBundle() {
  const dir = path.resolve(__dirname, "../../../../samples/demo-escape");
  const read = (f: string) => JSON.parse(readFileSync(path.join(dir, f), "utf-8"));
  const scenes: Record<string, unknown> = {};
  for (const f of readdirSync(path.join(dir, "scenes"))) {
    if (f.endsWith(".json")) scenes[`scenes/${f}`] = read(`scenes/${f}`);
  }
  return migrateBundle({ project: read("project.json"), graph: read("graph.json"), scenes });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BranchCutGame title screen and save / load", () => {
  it("hides Extra when disabled even after the flowchart has been unlocked", () => {
    const bundle = loadDemoBundle();
    const storage = new MemoryStorageAdapter();
    storage.saveMeta({ ...createInitialMeta(bundle.project), unlockedFlowchart: true });

    bundle.project.titleScreen = { showExtra: false };
    const { rerender } = render(<BranchCutGame bundle={bundle} storage={storage} />);
    expect(screen.queryByRole("button", { name: "Extra" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New Game" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();

    const enabled = { ...bundle, project: { ...bundle.project, titleScreen: { showExtra: true } } };
    rerender(<BranchCutGame bundle={enabled} storage={storage} />);
    expect(screen.getByRole("button", { name: "Extra" })).toBeEnabled();
  });

  it("New Game, quit, reopen, Continue, Extra jump and ending replay keep every record exact", () => {
    const bundle = loadDemoBundle();
    const id = bundle.project.id;
    const map = new Map<string, string>();
    const backing: KeyValueStorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k)
    };
    const storage = () => new BrowserStorageAdapter(backing, "bc_game");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    // Each "reopen" is a fresh mount over the same stored strings, like reloading the page.
    const reopen = () => {
      cleanup();
      render(<BranchCutGame bundle={bundle} storage={storage()} instantText={true} />);
    };
    const item = (name: string) => screen.getByRole("button", { name: new RegExp(name) });
    const stage = () => document.querySelector(".bc-stage")!;
    const toTitle = () => fireEvent.click(screen.getByRole("button", { name: "플레이어 닫기" }));
    const run = () => storage().loadRun(id)!;
    const meta = () => storage().loadMeta(id)!;

    reopen();
    expect(screen.getByRole("heading", { name: bundle.project.title })).toBeInTheDocument();
    expect(item("New Game")).toBeEnabled();
    expect(item("Continue")).toBeDisabled();
    expect(item("Extra")).toBeDisabled();

    // New game -> branch 1 -> desk search; quit in the middle of the desk scene
    fireEvent.click(item("New Game"));
    expect(confirm).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) fireEvent.click(stage());
    fireEvent.click(screen.getByText(/안내 데스크 서랍을 재빨리 뒤져본다/));
    expect(screen.getByText(/4층 시계 점검표/)).toBeInTheDocument();
    expect(run().variables).toEqual({ luck: 15, health: 70 });
    toTitle();
    expect(item("Continue")).toBeEnabled();

    // Continue goes back to branch 1 with its arrival parameters, not the desk scene's
    reopen();
    fireEvent.click(item("Continue"));
    expect(screen.getByText(/검은 연기가 복도를 덮치고 있다/)).toBeInTheDocument();
    expect(run().currentNodeId).toBe("branch_01_corridor");
    expect(run().variables).toEqual({ luck: 5, health: 80 });

    // Desk again, back at branch 1 (luck +10 is once per run), quit while choosing
    fireEvent.click(screen.getByText(/안내 데스크 서랍을 재빨리 뒤져본다/));
    fireEvent.click(stage());
    expect(run().phase).toBe("branch_choice");
    expect(run().variables).toEqual({ luck: 15, health: 70 });
    toTitle();

    reopen();
    fireEvent.click(item("Continue"));
    expect(run().variables).toEqual({ luck: 15, health: 70 });
    // the once-per-run key survived the reload: luck does not grow again
    fireEvent.click(screen.getByText(/안내 데스크 서랍을 재빨리 뒤져본다/));
    fireEvent.click(stage());
    expect(run().variables).toEqual({ luck: 15, health: 60 });

    // Stairs -> branch 2, where the secret choice needs luck >= 10
    fireEvent.click(screen.getByText(/비상계단 문을 밀고 나간다/));
    for (let i = 0; i < 3; i++) fireEvent.click(stage());
    expect(screen.getByText(/방화문 너머에서 뜨거운 열기가/)).toBeInTheDocument();
    toTitle();

    reopen();
    fireEvent.click(item("Continue"));
    expect(screen.getByRole("button", { name: /벽시계에 손을 댄다/ })).toBeEnabled();
    expect(run().variables).toEqual({ luck: 15, health: 50 });

    // Finish ending 1: no Continue after an ending, Extra unlocks
    fireEvent.click(screen.getByText(/옥상 해치로 오른다/));
    for (let i = 0; i < 3; i++) fireEvent.click(stage());
    expect(screen.getByText(/END_01_DAWN_RESCUE/)).toBeInTheDocument();
    toTitle();
    expect(item("Continue")).toBeDisabled();
    expect(item("Extra")).toBeEnabled();
    expect(meta().unlockedEndings).toEqual(["END_01_DAWN_RESCUE"]);
    expect(meta().unlockedFlowchart).toBe(true);
    expect(meta().gameOverCount).toBe(0);
    const metaAfterEnding = meta();

    // Extra: restart at branch 2 with the parameters recorded there
    reopen();
    fireEvent.click(item("Extra"));
    expect(screen.getByRole("dialog", { name: "분기 지도" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /4층 비상계단 분기/ }));
    fireEvent.click(screen.getByRole("button", { name: /여기서 다시 시작/ }));
    expect(screen.getByRole("button", { name: /벽시계에 손을 댄다/ })).toBeEnabled();
    expect(run().variables).toEqual({ luck: 15, health: 50 });
    toTitle();
    expect(item("Continue")).toBeEnabled();

    // Extra: replay ending 1; the Continue save (branch 2) is untouched
    fireEvent.click(item("Extra"));
    fireEvent.click(screen.getByRole("button", { name: /엔딩 1: 새벽의 헬기장/ }));
    fireEvent.click(screen.getByRole("button", { name: /엔딩 다시 보기/ }));
    expect(confirm).not.toHaveBeenCalled();
    for (let i = 0; i < 5 && !screen.queryByText(/END_01_DAWN_RESCUE/); i++) fireEvent.click(stage());
    expect(screen.getByText(/END_01_DAWN_RESCUE/)).toBeInTheDocument();
    toTitle();
    expect(meta()).toEqual(metaAfterEnding); // replay adds nothing twice
    reopen();
    fireEvent.click(item("Continue"));
    expect(screen.getByText(/방화문 너머에서 뜨거운 열기가/)).toBeInTheDocument();
    toTitle();

    // New Game over a Continue save asks first; "cancel" keeps the save
    confirm.mockReturnValue(false);
    fireEvent.click(item("New Game"));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(item("Continue")).toBeEnabled();

    // Reset wipes everything
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: /기록 초기화/ }));
    expect(storage().loadMeta(id)).toBeNull();
    expect(storage().loadRun(id)).toBeNull();
    expect(item("Continue")).toBeDisabled();
    expect(item("Extra")).toBeDisabled();
  });

  it("shows the title art when the project sets one", () => {
    const bundle = loadDemoBundle();
    const cg = Object.keys(bundle.project.assets.cutscenes)[0]!;
    bundle.project.titleScreen = { image: cg };
    render(
      <BranchCutGame
        bundle={bundle}
        storage={new BrowserStorageAdapter(null)}
        resolveAssetUrl={(p) => `/game/${p}`}
      />
    );
    const img = document.querySelector(".bc-title-art") as HTMLImageElement;
    expect(img.getAttribute("src")).toMatch(/^\/game\/assets\//);
    expect(screen.getByRole("heading", { name: bundle.project.title })).toHaveClass("bc-sr-only");
  });
});
