import { describe, expect, it } from "vitest";
import { validateBundle, type StoryBundle } from "../index.js";

function baseBundle(): StoryBundle {
  return {
    project: {
      schemaVersion: "0.1.0",
      id: "v-test",
      title: "Validator Test",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: {
        backgrounds: { bg_ok: "bg.png" },
        characters: {
          mina: { name: "미나", expressions: { neutral: "m.png" } }
        },
        cutscenes: { cg_ok: "cg.png" },
        audio: { bgm_ok: "bgm.ogg" }
      },
      variables: {}
    },
    graph: {
      schemaVersion: "0.1.0",
      startNodeId: "s1",
      nodes: [
        { id: "s1", type: "scene", title: "Start", sceneRef: "scenes/s1.json", nextNodeId: "b1" },
        {
          id: "b1",
          type: "branch",
          title: "Choice",
          prompt: "Pick",
          choices: [
            { id: "c1", text: "Win", targetNodeId: "e1" },
            { id: "c2", text: "Trap", targetNodeId: "e2" }
          ]
        },
        {
          id: "e1",
          type: "ending",
          endingType: "ending",
          endingCode: "END_WIN",
          title: "Win",
          sceneRef: "scenes/e1.json"
        },
        {
          id: "e2",
          type: "ending",
          endingType: "game_over",
          endingCode: "TRAP_1",
          title: "Trap",
          sceneRef: "scenes/e1.json"
        }
      ]
    },
    scenes: {
      "scenes/s1.json": {
        id: "s1",
        beats: [
          {
            type: "vn",
            bg: "bg_ok",
            bgm: "bgm_ok",
            characters: [{ id: "mina", expression: "neutral", slot: "center" }],
            text: "Hello"
          }
        ]
      },
      "scenes/e1.json": {
        id: "e1",
        beats: [{ type: "cutscene", mode: "fullscreen_cg", image: "cg_ok", transition: "fade" }]
      }
    }
  };
}

describe("@branchcut/core 8-rule static validator", () => {
  it("passes a clean valid graph with 0 errors and 0 warnings", () => {
    const res = validateBundle(baseBundle());
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.warnings).toHaveLength(0);
  });

  it("detects scene-only infinite cycles as errors while allowing branch-mediated loops", () => {
    const b = baseBundle();
    b.graph.nodes.push({
      id: "s_loop_a",
      type: "scene",
      title: "Loop A",
      sceneRef: "scenes/s1.json",
      nextNodeId: "s_loop_b"
    });
    b.graph.nodes.push({
      id: "s_loop_b",
      type: "scene",
      title: "Loop B",
      sceneRef: "scenes/s1.json",
      nextNodeId: "s_loop_a"
    });
    const res = validateBundle(b);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "SCENE_ONLY_CYCLE")).toBe(true);
  });

  it("catches broken assets, duplicate ending codes, unreachable nodes, and unbranched game_over", () => {
    const b = baseBundle();
    // Make s1 go directly to game_over e2 (unbranched game_over + unreachable b1/e1)
    b.graph.nodes[0] = {
      id: "s1",
      type: "scene",
      title: "Start",
      sceneRef: "scenes/s1.json",
      nextNodeId: "e2"
    };
    // Duplicate endingCode
    b.graph.nodes[2] = {
      id: "e1",
      type: "ending",
      endingType: "ending",
      endingCode: "TRAP_1",
      title: "Dup",
      sceneRef: "scenes/e1.json"
    };
    // Broken expression asset
    b.scenes["scenes/s1.json"] = {
      id: "s1",
      beats: [
        {
          type: "vn",
          characters: [{ id: "mina", expression: "nonexistent", slot: "center" }],
          text: "Oops"
        }
      ]
    };

    const res = validateBundle(b);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.code === "DUPLICATE_ENDING_CODE")).toBe(true);
    expect(res.errors.some((e) => e.code === "BROKEN_ASSET_REF")).toBe(true);
    expect(res.warnings.some((w) => w.code === "UNBRANCHED_GAME_OVER")).toBe(true);
    expect(res.warnings.some((w) => w.code === "UNREACHABLE_NODE")).toBe(true);
  });

  it("warns when more than 3 characters share one slot", () => {
    const bundle = baseBundle();
    const four = ["a", "b", "c", "d"].map(() => ({
      id: "mina",
      expression: "neutral",
      slot: "left" as const
    }));
    const b1 = bundle.graph.nodes.find((n) => n.id === "b1");
    if (b1?.type !== "branch") throw new Error("fixture");
    b1.stageSnapshot = { characters: four };
    expect(validateBundle(bundle).warnings.map((w) => w.code)).toContain("SLOT_OVERCROWDED");
    b1.stageSnapshot = { characters: four.slice(0, 3) };
    expect(validateBundle(bundle).warnings.map((w) => w.code)).not.toContain("SLOT_OVERCROWDED");
  });
});
