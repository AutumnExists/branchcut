import { describe, expect, it } from "vitest";
import { createInitialMeta, projectFlowchart, type StoryBundle } from "../index.js";

function makeBundle(): StoryBundle {
  return {
    project: {
      schemaVersion: "0.2.0",
      id: "fw",
      title: "FW",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: { backgrounds: {}, characters: {}, cutscenes: {}, audio: {} },
      variables: { luck: { type: "int", min: 0, max: 10, default: 0 } }
    },
    graph: {
      schemaVersion: "0.2.0",
      startNodeId: "s1",
      nodes: [
        { id: "s1", type: "scene", title: "Intro", sceneRef: "s.json", nextNodeId: "b1" },
        {
          id: "b1",
          type: "branch",
          title: "First Fork",
          prompt: "?",
          choices: [
            { id: "c_a", text: "Path A", targetNodeId: "e_a" },
            { id: "c_b", text: "Path B", targetNodeId: "s_b" },
            { id: "c_trap", text: "Trap", targetNodeId: "go_1" },
            { id: "c_loop", text: "Look again", targetNodeId: "s1" }
          ]
        },
        {
          id: "e_a",
          type: "ending",
          endingType: "ending",
          endingCode: "END_A",
          title: "Ending A",
          sceneRef: "s.json"
        },
        { id: "s_b", type: "scene", title: "Secret B", sceneRef: "s.json", nextNodeId: "cond" },
        {
          id: "cond",
          type: "condition",
          title: "Lucky?",
          rules: [
            {
              id: "r1",
              targetNodeId: "b2",
              conditions: [{ variableId: "luck", op: ">=", value: 5 }]
            }
          ],
          defaultTargetNodeId: "e_deep"
        },
        {
          id: "b2",
          type: "branch",
          title: "Second Fork",
          prompt: "?",
          choices: [{ id: "c_x", text: "Go", targetNodeId: "e_deep" }]
        },
        {
          id: "e_deep",
          type: "ending",
          endingType: "ending",
          endingCode: "END_DEEP",
          title: "True Ending Spoiler",
          sceneRef: "s.json"
        },
        {
          id: "go_1",
          type: "ending",
          endingType: "game_over",
          endingCode: "TRAP",
          title: "Trap",
          sceneRef: "s.json"
        }
      ]
    },
    scenes: { "s.json": { id: "s", beats: [] } }
  } as StoryBundle;
}

describe("@branchcut/core branch map projection", () => {
  const bundle = makeBundle();
  const meta = createInitialMeta(bundle.project);
  meta.unlockedFlowchart = true;
  meta.visitedNodeIds = ["s1", "b1", "e_a", "go_1"];
  meta.selectedChoiceIds = ["c_a", "c_trap"];
  const view = projectFlowchart(bundle, meta, "b1");
  const node = (id: string) => view.nodes.find((n) => n.id === id)!;
  const edge = (s: string, t: string) => view.edges.find((e) => e.source === s && e.target === t);

  it("shows only start, branch and ending nodes, the whole skeleton with unvisited as ???", () => {
    expect(view.nodes.map((n) => n.id).sort()).toEqual(
      ["b1", "b2", "e_a", "e_deep", "go_1", "s1"].sort()
    );
    expect(node("s1").kind).toBe("start");
    expect(node("go_1").kind).toBe("game_over");
    expect(node("e_deep")).toMatchObject({ visibility: "masked", title: "???", endingCode: undefined });
    expect(node("b1")).toMatchObject({ visibility: "visited", title: "First Fork", choiceCount: 4, choicesTaken: 2 });
  });

  it("collapses scenes and conditions into arrows and drops self-loops", () => {
    expect(edge("s1", "b1")?.taken).toBe(true);
    expect(edge("b1", "e_a")).toMatchObject({ taken: true, label: "Path A" });
    // c_b passes through s_b and the condition to both of its targets
    expect(edge("b1", "b2")).toMatchObject({ taken: false, label: undefined });
    expect(edge("b1", "e_deep")).toMatchObject({ taken: false, label: undefined });
    expect(edge("b2", "e_deep")).toBeDefined();
    // c_loop: b1 -> s1 -> b1 is a self-loop
    expect(edge("b1", "b1")).toBeUndefined();
  });

  it("marks restart and replay actions", () => {
    expect(node("s1").jumpable).toBe(true);
    expect(node("b1").jumpable).toBe(true);
    expect(node("b2").jumpable).toBe(false);
    expect(node("e_a").replayable).toBe(true);
    expect(node("go_1").replayable).toBe(false);
    expect(node("e_deep").replayable).toBe(false);
    expect(node("b1").isCurrent).toBe(true);
  });

  it("lays out columns by depth from the start, positions independent of progress", () => {
    expect(node("s1").position.x).toBe(0);
    expect(node("b1").position.x).toBe(1);
    expect(node("e_a").position.x).toBe(2);
    expect(node("b2").position.x).toBe(2);
    expect(node("e_deep").position.x).toBe(2);
    expect(view.columns).toBe(3);
    expect(view.rows).toBe(4);
    const rows = view.nodes.filter((n) => n.position.x === 2).map((n) => n.position.y);
    expect(new Set(rows).size).toBe(rows.length);

    const fresh = projectFlowchart(bundle, createInitialMeta(bundle.project));
    expect(fresh.nodes.map((n) => [n.id, n.position])).toEqual(
      view.nodes.map((n) => [n.id, n.position])
    );
    expect(fresh.nodes.every((n) => n.visibility === "masked")).toBe(true);
  });
});
