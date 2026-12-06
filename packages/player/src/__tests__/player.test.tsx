import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryStorageAdapter, migrateBundle } from "@branchcut/core";
import { BranchCutPlayer } from "../BranchCutPlayer.js";

function loadDemoBundle() {
  const sampleDir = path.resolve(__dirname, "../../../../samples/demo-escape");
  const project = JSON.parse(readFileSync(path.join(sampleDir, "project.json"), "utf-8"));
  const graph = JSON.parse(readFileSync(path.join(sampleDir, "graph.json"), "utf-8"));
  const scenesDir = path.join(sampleDir, "scenes");
  const scenes: Record<string, unknown> = {};
  for (const file of readdirSync(scenesDir)) {
    if (file.endsWith(".json")) {
      scenes[`scenes/${file}`] = JSON.parse(
        readFileSync(path.join(scenesDir, file), "utf-8")
      );
    }
  }
  return migrateBundle({ project, graph, scenes });
}

describe("@branchcut/player integration (demo-escape v0.2)", () => {
  it("runs full v0.2 loop: Trap -> Rewind + Deja-Vu retry cutscene -> Back-edge desk loop -> Condition check -> Ending 1 -> Flowchart jump with snapshot -> Ending 2", () => {
    const bundle = loadDemoBundle();
    const storage = new MemoryStorageAdapter();

    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={storage}
        instantText={true}
      />
    );

    const fcBtn = screen.getByRole("button", { name: /분기 지도/i });
    expect(fcBtn).toBeDisabled();

    // Advance 3 beats of intro_quake
    const stage = document.querySelector(".bc-stage")!;
    fireEvent.click(stage);
    fireEvent.click(stage);
    fireEvent.click(stage);

    expect(screen.getByText(/검은 연기가 복도를 덮치고 있다/)).toBeInTheDocument();

    // Pick elevator trap -> panel_sequence (vertical top/bottom) -> fullscreen_cg -> game_over
    fireEvent.click(screen.getByText(/엘리베이터를 탄다/));
    fireEvent.click(stage);
    expect(screen.getByText(/패널 1 \/ 2/)).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-mode-vertical")).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-pin-top")).toBeInTheDocument();
    fireEvent.click(stage);
    expect(screen.getByText(/패널 2 \/ 2/)).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-pin-bottom")).toBeInTheDocument();
    fireEvent.click(stage);
    fireEvent.click(stage);

    expect(screen.getByText(/TRAP_01_ELEVATOR/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /직전 분기점으로 돌아가기/ }));

    // Rewind triggers Deja-Vu retry-only cutscene first!
    expect(screen.getByText(/쇠줄이 끊어지는 소리를 들은 것 같은데/)).toBeInTheDocument();
    fireEvent.click(stage);

    // Back at branch_01_corridor with previous choice marked "선택함"
    expect(screen.getByText(/선택함/)).toBeInTheDocument();

    // Take back-edge loop: search desk (luck 5 -> 15, health 80 -> 70) -> back to branch_01_corridor
    fireEvent.click(screen.getByText(/안내 데스크 서랍을 재빨리 뒤져본다/));
    expect(screen.getByText(/4층 시계 점검표/)).toBeInTheDocument();
    fireEvent.click(stage);
    expect(screen.getByText(/검은 연기가 복도를 덮치고 있다/)).toBeInTheDocument();

    // Choose stairs -> 3 VN beats -> branch_02_fire_door (luck=15 so clock choice is UNLOCKED!)
    fireEvent.click(screen.getByText(/비상계단 문을 밀고 나간다/));
    fireEvent.click(stage);
    fireEvent.click(stage);
    fireEvent.click(stage);
    expect(screen.getByText(/방화문 너머에서 뜨거운 열기가/)).toBeInTheDocument();

    // Climb roof ladder -> 2 beats (VN + wait) -> cond_roof_check (health=60 >= 30) -> Ending 1
    fireEvent.click(screen.getByText(/옥상 해치로 오른다/));
    fireEvent.click(stage); // to wait
    fireEvent.click(stage); // skip wait -> cond_roof_check -> ending CG
    fireEvent.click(stage); // finalize story ending

    expect(screen.getByText(/END_01_DAWN_RESCUE/)).toBeInTheDocument();
    expect(screen.getByText(/분기 지도\(Flowchart\)가 해금되었습니다/)).toBeInTheDocument();

    // Open Flowchart modal and jump directly to branch_02_fire_door (restores luck=15 snapshot!)
    fireEvent.click(screen.getByRole("button", { name: /분기 지도 열기/ }));
    expect(screen.getByRole("dialog", { name: "분기 지도" })).toBeInTheDocument();
    expect(screen.getAllByText("???").length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole("button", { name: /4층 비상계단 분기/ }));
    expect(screen.getByText(/방화문 너머에서 뜨거운 열기가/)).toBeInTheDocument();

    // Pick secret clock choice -> horizontal 2-panel sequence (left/right) -> Ending 2!
    fireEvent.click(screen.getByText(/벽시계에 손을 댄다/));
    expect(document.querySelector(".bc-panel-mode-horizontal")).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-pin-left")).toBeInTheDocument();
    fireEvent.click(stage);
    expect(document.querySelector(".bc-panel-pin-right")).toBeInTheDocument();
    fireEvent.click(stage);
    expect(screen.getByText(/END_02_LOOP_TRUTH/)).toBeInTheDocument();
    expect(storage.loadMeta(bundle.project.id)?.unlockedEndings).toEqual([
      "END_01_DAWN_RESCUE",
      "END_02_LOOP_TRUTH"
    ]);
  });

  it("supports showDebugHud live integer editing to unlock show_locked choices immediately", () => {
    const bundle = loadDemoBundle();
    render(
      <BranchCutPlayer
        bundle={bundle}
        initialNodeId="branch_02_fire_door"
        ignoreUnlockGate={true}
        storage={new MemoryStorageAdapter()}
        instantText={true}
        showDebugHud={true}
      />
    );

    // Default luck=5 -> clock choice is visible but LOCKED with hint
    const clockBtn = screen.getByRole("button", { name: /벽시계에 손을 댄다/ });
    expect(clockBtn).toBeDisabled();
    expect(screen.getByText(/행운 10 이상/)).toBeInTheDocument();

    // Edit luck in Debug HUD directly to 12 -> choice unlocks immediately!
    const luckInput = screen.getByLabelText("행운 값") as HTMLInputElement;
    fireEvent.change(luckInput, { target: { value: "12" } });
    expect(clockBtn).not.toBeDisabled();
  });

  it("applies character themeColor, scale/offsetY, and falls back to default expression when expression is missing", () => {
    const bundle = loadDemoBundle();
    bundle.project.assets.characters.mina!.themeColor = "#38bdf8";
    bundle.project.assets.characters.mina!.scale = 1.25;
    bundle.project.assets.characters.mina!.offsetY = -24;
    bundle.scenes["scenes/intro_quake.json"]!.beats[0] = {
      type: "vn",
      bg: "bg_hallway_smoke",
      speakerCharacterId: "mina",
      speaker: "미나",
      characters: [{ id: "mina", expression: "deleted_expr", slot: "center" }],
      text: "폴백 테스트 대사"
    };

    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={new MemoryStorageAdapter()}
        instantText={true}
      />
    );

    const badge = document.querySelector(".bc-speaker-badge") as HTMLElement;
    expect(badge).toHaveTextContent("미나");
    expect(badge.style.backgroundColor).toBe("rgb(56, 189, 248)");

    const charImg = document.querySelector(".bc-char-img") as HTMLImageElement;
    expect(charImg.getAttribute("src")).toContain("mina_neutral.svg");
    expect(charImg.style.transform).toBe("translateY(-24px) scale(1.25)");
  });

  it("preserves explicit speaker display label when paired with speakerCharacterId", () => {
    const bundle = loadDemoBundle();
    bundle.project.assets.characters.mina!.themeColor = "#a78bfa";
    bundle.scenes["scenes/intro_quake.json"]!.beats[0] = {
      type: "vn",
      bg: "bg_hallway_smoke",
      speakerCharacterId: "mina",
      speaker: "미나 (V.O.)",
      text: "무전 테스트"
    };

    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={new MemoryStorageAdapter()}
        instantText={true}
      />
    );

    const badge = document.querySelector(".bc-speaker-badge") as HTMLElement;
    expect(badge).toHaveTextContent("미나 (V.O.)");
    expect(badge.style.backgroundColor).toBe("rgb(167, 139, 250)");
  });
});
