import { describe, expect, it } from "vitest";
import {
  layoutStageCharacters,
  createEmptyStage,
  mergeStageSnapshot,
  reduceStageWithBeat,
  resolveStaticStageAtNode,
  type StoryBundle
} from "../index.js";

describe("@branchcut/core stage reducer & static snapshot resolver", () => {
  it("inherits previous stage fields on VN beats and supports explicit overrides", () => {
    let stage = createEmptyStage();
    stage = reduceStageWithBeat(stage, {
      type: "vn",
      bg: "bg_a",
      bgm: "bgm_1",
      characters: [{ id: "mina", expression: "neutral", slot: "center" }],
      text: "line 1"
    }).stage;

    // Next beat changes only text: bg/bgm/characters persist
    stage = reduceStageWithBeat(stage, {
      type: "vn",
      text: "line 2"
    }).stage;
    expect(stage.bg).toBe("bg_a");
    expect(stage.bgm).toBe("bgm_1");
    expect(stage.characters).toHaveLength(1);

    // Snapshot override changes only bgm, keeps bg & characters
    const merged = mergeStageSnapshot(stage, { bgm: "bgm_2" });
    expect(merged.bg).toBe("bg_a");
    expect(merged.bgm).toBe("bgm_2");
    expect(merged.characters).toHaveLength(1);
  });

  it("reconstructs static stage at downstream branch without manual stageSnapshot", () => {
    const bundle: StoryBundle = {
      project: {
        schemaVersion: "0.1.0",
        id: "p",
        title: "P",
        locale: "ko-KR",
        rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
        assets: { backgrounds: {}, characters: {}, cutscenes: {}, audio: {} },
        variables: {}
      },
      graph: {
        schemaVersion: "0.1.0",
        startNodeId: "s1",
        nodes: [
          { id: "s1", type: "scene", title: "S1", sceneRef: "scenes/s1.json", nextNodeId: "b1" },
          {
            id: "b1",
            type: "branch",
            title: "B1",
            prompt: "?",
            choices: [{ id: "c1", text: "go", targetNodeId: "s2" }]
          },
          { id: "s2", type: "scene", title: "S2", sceneRef: "scenes/s2.json", nextNodeId: "b2" },
          {
            id: "b2",
            type: "branch",
            title: "B2",
            prompt: "??",
            stageSnapshot: { bgm: "bgm_override" },
            choices: []
          }
        ]
      },
      scenes: {
        "scenes/s1.json": {
          id: "s1",
          beats: [{ type: "vn", bg: "bg_1", bgm: "bgm_1", text: "hi" }]
        },
        "scenes/s2.json": {
          id: "s2",
          beats: [
            {
              type: "vn",
              bg: "bg_2",
              characters: [{ id: "mina", expression: "panic", slot: "left" }],
              text: "next"
            }
          ]
        }
      }
    };

    const atB2 = resolveStaticStageAtNode(bundle, "b2");
    expect(atB2.bg).toBe("bg_2");
    expect(atB2.bgm).toBe("bgm_override");
    expect(atB2.characters).toEqual([{ id: "mina", expression: "panic", slot: "left" }]);
  });
});

describe("layoutStageCharacters", () => {
  const cast = [
    { id: "park", expression: "scared", slot: "left" as const },
    { id: "miyu", expression: "damaged", slot: "left" as const },
    { id: "bot", expression: "alert", slot: "right" as const }
  ];

  it("stacks a shared slot: later entry in front toward center, earlier one behind and outward", () => {
    const [park, miyu, bot] = layoutStageCharacters(cast, null);
    expect(miyu).toMatchObject({ offsetX: 0, scale: 1, active: true });
    expect(park!.offsetX).toBeLessThan(0);
    expect(park!.scale).toBeLessThan(1);
    expect(park!.zIndex).toBeLessThan(miyu!.zIndex);
    expect(bot).toMatchObject({ offsetX: 0, scale: 1, active: true });
  });

  it("lights only the speaker and pulls them to the front; an off-stage voice dims everyone", () => {
    const [park, miyu, bot] = layoutStageCharacters(cast, "park");
    expect(park!.active).toBe(true);
    expect(park!.zIndex).toBeGreaterThan(miyu!.zIndex);
    expect(miyu!.active).toBe(false);
    expect(bot!.active).toBe(false);
    expect(layoutStageCharacters(cast, "화면").every((l) => !l.active)).toBe(true);
  });
});
