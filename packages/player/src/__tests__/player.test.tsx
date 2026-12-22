import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryStorageAdapter, migrateBundle } from "@branchcut/core";
import { BranchCutPlayer, type NodePanelContext } from "../BranchCutPlayer.js";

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
    fireEvent.click(screen.getByRole("button", { name: /여기서 다시 시작/ }));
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
    // bust preset (1.9x, +400) by default, character scale/offsetY on top
    expect(charImg.style.transform).toBe("translateY(calc(376 * 100cqh / 720)) scale(2.375)");
  });

  it("dims non-speakers in a shared slot and shows current node info in the debug HUD", () => {
    const bundle = loadDemoBundle();
    bundle.project.assets.characters.rival = { ...bundle.project.assets.characters.mina!, name: "라이벌" };
    bundle.scenes["scenes/intro_quake.json"]!.beats[0] = {
      type: "vn",
      bg: "bg_hallway_smoke",
      speakerCharacterId: "mina",
      characters: [
        { id: "rival", expression: "default", slot: "left" },
        { id: "mina", expression: "default", slot: "left" }
      ],
      text: "둘이 한쪽에"
    };

    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={new MemoryStorageAdapter()}
        instantText={true}
        showDebugHud={true}
      />
    );

    const slots = Array.from(document.querySelectorAll(".bc-char-slot")) as HTMLElement[];
    expect(slots).toHaveLength(2);
    expect(slots[0]).toHaveClass("bc-char-dim"); // rival: listening, behind
    expect(slots[1]).not.toHaveClass("bc-char-dim"); // mina: speaking, in front
    expect(slots[0]!.style.transform).toContain("translateX(-9cqw)");

    const info = screen.getByLabelText("현재 노드 정보");
    expect(info).toHaveTextContent(bundle.graph.startNodeId);
    fireEvent.click(screen.getByRole("button", { name: /디버그 HUD/ }));
    expect(screen.queryByLabelText("현재 노드 정보")).toBeNull();
  });

  it("steps back with Backspace only in debug mode", () => {
    const bundle = loadDemoBundle();
    const beats = bundle.scenes["scenes/intro_quake.json"]!.beats;
    beats[0] = { type: "vn", bg: "bg_hallway_smoke", text: "첫 번째 줄" };
    beats[1] = { type: "vn", text: "두 번째 줄" };

    const { unmount } = render(
      <BranchCutPlayer bundle={bundle} storage={new MemoryStorageAdapter()} instantText={true} showDebugHud={true} />
    );
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByText("두 번째 줄")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.getByText("첫 번째 줄")).toBeInTheDocument();
    unmount();

    render(<BranchCutPlayer bundle={bundle} storage={new MemoryStorageAdapter()} instantText={true} />);
    fireEvent.keyDown(window, { key: " " });
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.getByText("두 번째 줄")).toBeInTheDocument();
  });

  it("follows the playing beat and rebuilds the stage when the bundle is edited mid-play", () => {
    const bundle = loadDemoBundle();
    const ref = "scenes/intro_quake.json";
    const a = { type: "vn", bg: "bg_hallway_smoke", text: "첫 번째 줄" } as const;
    const b = { type: "vn", text: "두 번째 줄" } as const;
    bundle.scenes[ref]!.beats = [a, b];
    const otherBg = Object.keys(bundle.project.assets.backgrounds).find(
      (id) => id !== "bg_hallway_smoke"
    )!;
    const ctxs: NodePanelContext[] = [];
    const props = {
      storage: new MemoryStorageAdapter(),
      instantText: true,
      showDebugHud: true,
      renderNodePanel: (ctx: NodePanelContext) => {
        ctxs.push(ctx);
        return null;
      }
    };

    const { rerender } = render(<BranchCutPlayer bundle={bundle} {...props} />);
    fireEvent.keyDown(window, { key: " " });
    expect(ctxs[ctxs.length - 1]).toEqual({
      nodeId: bundle.graph.startNodeId,
      sceneRef: ref,
      beatIndex: 1
    });

    // insert a beat in front and change the bg of an earlier beat
    const edited = {
      ...bundle,
      scenes: {
        ...bundle.scenes,
        [ref]: {
          ...bundle.scenes[ref]!,
          beats: [{ type: "vn", text: "끼워 넣은 줄" } as const, { ...a, bg: otherBg }, b]
        }
      }
    };
    rerender(<BranchCutPlayer bundle={edited} {...props} />);
    expect(screen.getByText("두 번째 줄")).toBeInTheDocument();
    expect(ctxs[ctxs.length - 1]?.beatIndex).toBe(2);
    expect(screen.getByLabelText("현재 노드 정보")).toHaveTextContent(otherBg);

    // the edit cleared the debug step-back history
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(screen.getByText("두 번째 줄")).toBeInTheDocument();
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

  it("renders English UI chrome when project.locale starts with 'en'", () => {
    const bundle = loadDemoBundle();
    bundle.project.locale = "en-US";

    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={new MemoryStorageAdapter()}
        instantText={true}
        showDebugHud={true}
      />
    );

    expect(screen.getByRole("button", { name: /Branch Map/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Restart/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Debug HUD/i })).toBeInTheDocument();
    expect(screen.getByLabelText("Current Node Info")).toBeInTheDocument();
  });
});
