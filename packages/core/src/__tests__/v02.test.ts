import { describe, expect, it } from "vitest";
import {
  applyParameterEffectValue,
  createInitialState,
  detectBackEdgeIds,
  evaluateBranchChoices,
  findUnusedVariables,
  findVariableUsages,
  projectFlowchart,
  removeVariableSafe,
  renameVariableId,
  step,
  validateBundle,
  type StoryBundle
} from "../index.js";

function makeV2Bundle(): StoryBundle {
  return {
    project: {
      schemaVersion: "0.2.0",
      id: "v02-unit",
      title: "v0.2 Unit",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: { backgrounds: {}, characters: {}, cutscenes: {}, audio: {} },
      variables: {
        hp: { label: "체력", type: "int", defaultValue: 50, min: 0, max: 100, scope: "run" },
        luck: { label: "행운", type: "int", defaultValue: 0, min: -10, max: 50, scope: "run" },
        unused_var: { label: "미사용", type: "int", defaultValue: 0, scope: "run" }
      }
    },
    graph: {
      schemaVersion: "0.2.0",
      startNodeId: "s1",
      nodes: [
        {
          id: "s1",
          type: "scene",
          title: "도입",
          sceneRef: "scenes/s.json",
          nextNodeId: "b1",
          effects: [{ variableId: "luck", op: "add", value: 5, applyPolicy: "once_per_run" }]
        },
        {
          id: "b1",
          type: "branch",
          title: "분기1",
          prompt: "선택",
          onRetryFromGameOver: { sceneRef: "scenes/retry.json", playMode: "always" },
          choices: [
            { id: "c_trap", text: "함정", targetNodeId: "e_trap" },
            { id: "c_cond", text: "판정", targetNodeId: "cond1" },
            {
              id: "c_hidden",
              text: "숨김 선택지",
              targetNodeId: "e_win",
              conditions: [{ variableId: "luck", op: ">=", value: 20 }],
              whenLocked: "hide"
            }
          ]
        },
        {
          id: "cond1",
          type: "condition",
          title: "조건 분기",
          rules: [
            {
              id: "r_high",
              label: "행운 10+",
              conditions: [{ variableId: "luck", op: ">=", value: 10 }],
              targetNodeId: "e_win"
            }
          ],
          defaultTargetNodeId: "s1"
        },
        {
          id: "e_trap",
          type: "ending",
          endingType: "game_over",
          endingCode: "T1",
          title: "함정",
          sceneRef: "scenes/s.json"
        },
        {
          id: "e_win",
          type: "ending",
          endingType: "ending",
          endingCode: "W1",
          title: "승리",
          sceneRef: "scenes/s.json"
        }
      ]
    },
    scenes: {
      "scenes/s.json": { id: "s", beats: [{ type: "vn", text: "진행" }] },
      "scenes/retry.json": { id: "retry", beats: [{ type: "vn", text: "또 죽었어..." }] }
    }
  };
}

describe("@branchcut/core v0.2 parameters, conditions, loops & retry cutscene", () => {
  it("enforces integer Math.trunc truncation toward zero for positive and negative mul + clamps min/max", () => {
    const def = { label: "X", type: "int" as const, defaultValue: 0, min: -10, max: 10, scope: "run" as const };
    expect(applyParameterEffectValue(7, { variableId: "x", op: "mul", value: 0.5, applyPolicy: "always" }, def)).toBe(3);
    expect(applyParameterEffectValue(-7, { variableId: "x", op: "mul", value: 0.5, applyPolicy: "always" }, def)).toBe(-3);
    expect(applyParameterEffectValue(9, { variableId: "x", op: "mul", value: 1.9, applyPolicy: "always" }, def)).toBe(10);
    expect(applyParameterEffectValue(-9, { variableId: "x", op: "sub", value: 5, applyPolicy: "always" }, def)).toBe(-10);
  });

  it("plays retry cutscene every time when playMode is 'always'", () => {
    const b = makeV2Bundle();
    let res = step(b, createInitialState(b), { type: "START" });
    res = step(b, res.state, { type: "ADVANCE" }); // b1

    for (let i = 0; i < 2; i++) {
      res = step(b, res.state, { type: "CHOOSE", choiceId: "c_trap" });
      res = step(b, res.state, { type: "ADVANCE" }); // game_over
      res = step(b, res.state, { type: "RETRY_LAST_BRANCH" });
      expect(res.state.run.phase).toBe("playing_scene");
      expect(res.state.run.activeSceneRefOverride).toBe("scenes/retry.json");
      res = step(b, res.state, { type: "ADVANCE" });
      expect(res.state.run.phase).toBe("branch_choice");
    }
  });

  it("protects against soft-lock when all choices on a branch are hidden", () => {
    const b = makeV2Bundle();
    const branch = b.graph.nodes[1]!;
    if (branch.type === "branch") {
      branch.choices = [
        {
          id: "only_hidden",
          text: "불가능",
          targetNodeId: "e_win",
          conditions: [{ variableId: "luck", op: ">=", value: 999 }],
          whenLocked: "hide"
        }
      ];
      const evalRes = evaluateBranchChoices(branch, { luck: 0 });
      expect(evalRes.usedSoftLockFallback).toBe(true);
      expect(evalRes.visibleChoices).toHaveLength(1);
      expect(evalRes.visibleChoices[0]?.locked).toBe(false);
    }

    const val = validateBundle(b);
    expect(val.warnings.some((w) => w.code === "ALL_CHOICES_CONDITIONAL")).toBe(true);
  });

  it("blocks condition-only infinite loops in validator AND breaks at 64 hops at runtime", () => {
    const b = makeV2Bundle();
    b.graph.nodes.push({
      id: "cond_a",
      type: "condition",
      title: "무한 A",
      rules: [],
      defaultTargetNodeId: "cond_b"
    });
    b.graph.nodes.push({
      id: "cond_b",
      type: "condition",
      title: "무한 B",
      rules: [],
      defaultTargetNodeId: "cond_a"
    });
    const val = validateBundle(b);
    expect(val.valid).toBe(false);
    expect(val.errors.some((e) => e.code === "SCENE_ONLY_CYCLE")).toBe(true);

    const res = step(b, createInitialState(b), {
      type: "JUMP_TO_NODE",
      nodeId: "cond_a",
      ignoreUnlockGate: true
    });
    expect(res.events.some((e) => e.type === "ERROR" && e.code === "INFINITE_LOOP_GUARD")).toBe(
      true
    );
  });

  it("detects back-edges, supports variable usage/rename/safe-delete, and restores Flowchart branchSnapshots", () => {
    const b = makeV2Bundle();
    expect(validateBundle(b).valid).toBe(true); // Branch-mediated loop cond1 -> s1 is VALID!

    const backEdges = detectBackEdgeIds(b.graph);
    expect(backEdges.has("cond1:default->s1")).toBe(true);

    // Variable referential integrity
    expect(findVariableUsages(b, "luck").map((u) => u.nodeId).sort()).toEqual([
      "b1",
      "cond1",
      "s1"
    ]);
    expect(findUnusedVariables(b).has("unused_var")).toBe(true);

    const renamed = renameVariableId(b, "luck", "fortune");
    expect(renamed.renamed).toBe(true);
    expect(validateBundle(renamed.bundle).valid).toBe(true);
    expect(findVariableUsages(renamed.bundle, "fortune")).toHaveLength(3);

    const removed = removeVariableSafe(renamed.bundle, "fortune");
    expect(removed.project.variables.fortune).toBeUndefined();
    expect(validateBundle(removed).valid).toBe(true);

    // Flowchart branchSnapshots + debug variable override
    let res = step(b, createInitialState(b), { type: "START" });
    res = step(b, res.state, { type: "ADVANCE" }); // b1 (luck=5 saved in meta.branchSnapshots.b1)
    res = step(b, res.state, { type: "SET_VARIABLE_DEBUG", variableId: "luck", value: 25 });
    expect(res.state.run.variables.luck).toBe(25);
    res = step(b, res.state, { type: "CHOOSE", choiceId: "c_cond" }); // cond1 -> e_win
    res = step(b, res.state, { type: "ADVANCE" }); // story_ending unlocked
    expect(res.state.meta.unlockedFlowchart).toBe(true);

    // Project flowchart includes visited condition node
    const fc = projectFlowchart(b, res.state.meta, res.state.run.currentNodeId);
    expect(fc.nodes.some((n) => n.id === "cond1" && n.type === "condition")).toBe(true);

    // Jump to b1 from Flowchart restores b1's saved snapshot (luck=5)
    res = step(b, res.state, { type: "JUMP_TO_NODE", nodeId: "b1" });
    expect(res.state.run.variables.luck).toBe(5);
  });
});
