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

describe("@branchcut/player integration (demo-escape)", () => {
  it("runs full loop: VN -> Trap Game Over -> Rewind -> Story Ending -> Flowchart Fog-of-War Jump -> Ending 2", () => {
    const bundle = loadDemoBundle();
    const storage = new MemoryStorageAdapter();

    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={storage}
        instantText={true}
      />
    );

    // Flowchart button starts locked
    const fcBtn = screen.getByRole("button", { name: /분기 지도/i });
    expect(fcBtn).toBeDisabled();

    // Advance 3 beats of intro_quake
    const stage = document.querySelector(".bc-stage")!;
    fireEvent.click(stage);
    fireEvent.click(stage);
    fireEvent.click(stage);

    // Arrived at branch_01_corridor
    expect(screen.getByText(/검은 연기가 복도를 덮치고 있다/)).toBeInTheDocument();

    // Pick elevator trap
    fireEvent.click(screen.getByText(/엘리베이터를 탄다/));
    // Advance VN -> panel 1 (top) -> panel 2 (bottom) -> fullscreen_cg -> game_over
    fireEvent.click(stage);
    expect(screen.getByText(/패널 1 \/ 2/)).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-mode-vertical")).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-pin-top")).toBeInTheDocument();
    fireEvent.click(stage);
    expect(screen.getByText(/패널 2 \/ 2/)).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-pin-bottom")).toBeInTheDocument();
    fireEvent.click(stage);
    fireEvent.click(stage);

    // Game Over screen appears with immediate rewind CTA
    expect(screen.getByText(/TRAP_01_ELEVATOR/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /직전 분기점으로 돌아가기/ }));

    // Back at branch_01_corridor with previous choice marked "선택함"
    expect(screen.getByText(/선택함/)).toBeInTheDocument();

    // Choose stairs -> 3 VN beats -> branch_02_fire_door
    fireEvent.click(screen.getByText(/비상계단 문을 밀고 나간다/));
    fireEvent.click(stage);
    fireEvent.click(stage);
    fireEvent.click(stage);
    expect(screen.getByText(/방화문 너머에서 뜨거운 열기가/)).toBeInTheDocument();

    // Climb roof ladder -> 2 beats (VN + wait) -> ending_dawn_rescue CG -> story_ending
    fireEvent.click(screen.getByText(/옥상 해치로 오른다/));
    fireEvent.click(stage); // to wait
    fireEvent.click(stage); // skip wait -> ending CG
    fireEvent.click(stage); // finalize story ending

    expect(screen.getByText(/END_01_DAWN_RESCUE/)).toBeInTheDocument();
    expect(screen.getByText(/분기 지도\(Flowchart\)가 해금되었습니다/)).toBeInTheDocument();

    // Open Flowchart modal and verify fog-of-war ??? exists for unpicked choices
    fireEvent.click(screen.getByRole("button", { name: /분기 지도 열기/ }));
    expect(screen.getByRole("dialog", { name: "분기 지도" })).toBeInTheDocument();
    expect(screen.getAllByText("???").length).toBeGreaterThanOrEqual(2);

    // Jump directly to branch_02_fire_door from Flowchart
    fireEvent.click(screen.getByRole("button", { name: /4층 비상계단 분기/ }));
    expect(screen.getByText(/방화문 너머에서 뜨거운 열기가/)).toBeInTheDocument();

    // Pick secret clock choice -> 2-panel horizontal sequence (left / right) -> Ending 2!
    fireEvent.click(screen.getByText(/벽시계에 손을 댄다/));
    expect(document.querySelector(".bc-panel-mode-horizontal")).toBeInTheDocument();
    expect(document.querySelector(".bc-panel-pin-left")).toBeInTheDocument();
    fireEvent.click(stage); // panel 2
    expect(document.querySelector(".bc-panel-pin-right")).toBeInTheDocument();
    fireEvent.click(stage); // finalize Ending 2
    expect(screen.getByText(/END_02_LOOP_TRUTH/)).toBeInTheDocument();
    expect(storage.loadMeta(bundle.project.id)?.unlockedEndings).toEqual([
      "END_01_DAWN_RESCUE",
      "END_02_LOOP_TRUTH"
    ]);
  });

  it("applies character themeColor, scale/offsetY, and falls back to default expression when expression is missing", () => {
    const bundle = loadDemoBundle();
    bundle.project.assets.characters.mina!.themeColor = "#38bdf8";
    bundle.project.assets.characters.mina!.scale = 1.25;
    bundle.project.assets.characters.mina!.offsetY = -24;
    // Deliberately point beat 0 to a missing expression to verify runtime default fallback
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
});
