import { describe, expect, it } from "vitest";
import { createInitialMeta, projectFlowchart, type StoryBundle } from "../index.js";

describe("@branchcut/core flowchart fog-of-war projection", () => {
  it("shows visited nodes, masks 1-hop unvisited branch targets as ???, and hides deeper nodes", () => {
    const bundle: StoryBundle = {
      project: {
        schemaVersion: "0.1.0",
        id: "fw",
        title: "FW",
        locale: "ko-KR",
        rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
        assets: { backgrounds: {}, characters: {}, cutscenes: {}, audio: {} },
        variables: {}
      },
      graph: {
        schemaVersion: "0.1.0",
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
              { id: "c_b", text: "Path B", targetNodeId: "s_b" }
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
          { id: "s_b", type: "scene", title: "Secret B", sceneRef: "s.json", nextNodeId: "e_deep" },
          {
            id: "e_deep",
            type: "ending",
            endingType: "ending",
            endingCode: "END_DEEP",
            title: "True Ending Spoiler",
            sceneRef: "s.json"
          }
        ]
      },
      scenes: { "s.json": { id: "s", beats: [] } }
    };

    const meta = createInitialMeta(bundle.project);
    meta.unlockedFlowchart = true;
    meta.visitedNodeIds = ["s1", "b1", "e_a"];
    meta.selectedChoiceIds = ["c_a"];
    meta.unlockedEndings = ["END_A"];

    const view = projectFlowchart(bundle, meta, "e_a");
    const ids = view.nodes.map((n) => n.id);

    // s1, b1, e_a visited; s_b masked as ???; e_deep completely hidden!
    expect(ids).toEqual(["s1", "b1", "e_a", "s_b"]);
    expect(ids).not.toContain("e_deep");

    const maskedNode = view.nodes.find((n) => n.id === "s_b");
    expect(maskedNode?.visibility).toBe("masked");
    expect(maskedNode?.title).toBe("???");
    expect(maskedNode?.jumpable).toBe(false);

    const branchNode = view.nodes.find((n) => n.id === "b1");
    expect(branchNode?.jumpable).toBe(true);

    const untakenEdge = view.edges.find((e) => e.choiceId === "c_b");
    expect(untakenEdge?.taken).toBe(false);
    expect(untakenEdge?.label).toBe("???");
  });
});
