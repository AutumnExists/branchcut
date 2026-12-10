import { describe, expect, it } from "vitest";
import {
  analyzeRequiredAssets,
  applyParameterEffectValue,
  createInitialState,
  detectBackEdgeIds,
  evaluateBranchChoices,
  findUnusedVariables,
  findVariableUsages,
  projectFlowchart,
  pruneBundleForExport,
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

    // Branch map hides the condition node and draws b1 -> e_win through it
    const fc = projectFlowchart(b, res.state.meta, res.state.run.currentNodeId);
    expect(fc.nodes.some((n) => n.id === "cond1")).toBe(false);
    expect(fc.edges.some((e) => e.source === "b1" && e.target === "e_win" && e.taken)).toBe(true);

    // Jump to b1 from Flowchart restores b1's saved snapshot (luck=5)
    res = step(b, res.state, { type: "JUMP_TO_NODE", nodeId: "b1" });
    expect(res.state.run.variables.luck).toBe(5);
  });

  it("prioritizes game_over.onRetryFromGameOver per game_over.id and rewinds shared game_over dynamically to most recent branch (A-line vs N-line)", () => {
    const bundle: StoryBundle = {
      project: {
        schemaVersion: "0.2.0",
        id: "shared-retry-test",
        title: "Shared Retry",
        locale: "ko-KR",
        rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
        assets: { backgrounds: {}, characters: {}, cutscenes: {}, audio: {} },
        variables: {}
      },
      graph: {
        schemaVersion: "0.2.0",
        startNodeId: "b_split",
        nodes: [
          {
            id: "b_split",
            type: "branch",
            title: "줄 분기",
            prompt: "?",
            choices: [
              { id: "go_n", text: "N줄", targetNodeId: "g3_branch" },
              { id: "go_a", text: "A줄", targetNodeId: "g3a_branch" }
            ]
          },
          {
            id: "g3_branch",
            type: "branch",
            title: "N줄 분기",
            prompt: "?",
            onRetryFromGameOver: { sceneRef: "scenes/branch_fallback.json", playMode: "always" },
            choices: [
              { id: "n_trap1", text: "공유 함정", targetNodeId: "go_shared" },
              { id: "n_trap2", text: "개별 함정", targetNodeId: "go_trap2" },
              { id: "n_trap3", text: "폴백 함정", targetNodeId: "go_fallback" }
            ]
          },
          {
            id: "g3a_branch",
            type: "branch",
            title: "A줄 분기",
            prompt: "?",
            choices: [{ id: "a_trap1", text: "공유 함정", targetNodeId: "go_shared" }]
          },
          {
            id: "go_shared",
            type: "ending",
            endingType: "game_over",
            endingCode: "GO_SHARED",
            title: "공유 사망",
            sceneRef: "scenes/dead.json",
            onRetryFromGameOver: { sceneRef: "scenes/retry_shared.json", playMode: "once" }
          },
          {
            id: "go_trap2",
            type: "ending",
            endingType: "game_over",
            endingCode: "GO_TRAP2",
            title: "함정 2",
            sceneRef: "scenes/dead.json",
            onRetryFromGameOver: { sceneRef: "scenes/retry_trap2.json", playMode: "once" }
          },
          {
            id: "go_fallback",
            type: "ending",
            endingType: "game_over",
            endingCode: "GO_FALLBACK",
            title: "폴백 사망",
            sceneRef: "scenes/dead.json"
          }
        ]
      },
      scenes: {
        "scenes/dead.json": { id: "dead", beats: [{ type: "vn", text: "사망" }] },
        "scenes/retry_shared.json": { id: "r1", beats: [{ type: "vn", text: "공유 데자뷔" }] },
        "scenes/retry_trap2.json": { id: "r2", beats: [{ type: "vn", text: "함정2 데자뷔" }] },
        "scenes/branch_fallback.json": { id: "rf", beats: [{ type: "vn", text: "분기 폴백 데자뷔" }] }
      }
    };

    expect(validateBundle(bundle).valid).toBe(true);

    // 1. N-line: trap1 plays go_shared's retry (priority over g3_branch's fallback) once
    let res = step(bundle, createInitialState(bundle), { type: "START" });
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "go_n" });
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "n_trap1" });
    res = step(bundle, res.state, { type: "ADVANCE" }); // game_over
    res = step(bundle, res.state, { type: "RETRY_LAST_BRANCH" });
    expect(res.state.run.phase).toBe("playing_scene");
    expect(res.state.run.activeSceneRefOverride).toBe("scenes/retry_shared.json");
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.state.run.currentNodeId).toBe("g3_branch");

    // 2. Same branch, different trap2: plays go_trap2's own retry once!
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "n_trap2" });
    res = step(bundle, res.state, { type: "ADVANCE" });
    res = step(bundle, res.state, { type: "RETRY_LAST_BRANCH" });
    expect(res.state.run.activeSceneRefOverride).toBe("scenes/retry_trap2.json");
    res = step(bundle, res.state, { type: "ADVANCE" });

    // 3. Same branch, trap1 a 2nd time: skipped because go_shared already played once
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "n_trap1" });
    res = step(bundle, res.state, { type: "ADVANCE" });
    res = step(bundle, res.state, { type: "RETRY_LAST_BRANCH" });
    expect(res.state.run.phase).toBe("branch_choice");
    expect(res.state.run.activeSceneRefOverride).toBeNull();

    // 4. Trap without own retry falls back to branch.onRetryFromGameOver
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "n_trap3" });
    res = step(bundle, res.state, { type: "ADVANCE" });
    res = step(bundle, res.state, { type: "RETRY_LAST_BRANCH" });
    expect(res.state.run.activeSceneRefOverride).toBe("scenes/branch_fallback.json");

    // 5. A-line enters shared go_shared -> MUST rewind dynamically to g3a_branch!
    let aRes = step(bundle, createInitialState(bundle), { type: "START" });
    aRes = step(bundle, aRes.state, { type: "CHOOSE", choiceId: "go_a" });
    expect(aRes.state.run.currentNodeId).toBe("g3a_branch");
    aRes = step(bundle, aRes.state, { type: "CHOOSE", choiceId: "a_trap1" });
    aRes = step(bundle, aRes.state, { type: "ADVANCE" }); // game_over on go_shared
    aRes = step(bundle, aRes.state, { type: "RETRY_LAST_BRANCH" });
    expect(aRes.state.run.activeSceneRefOverride).toBe("scenes/retry_shared.json");
    aRes = step(bundle, aRes.state, { type: "ADVANCE" });
    expect(aRes.state.run.phase).toBe("branch_choice");
    expect(aRes.state.run.currentNodeId).toBe("g3a_branch");
  });

  it("tree-shakes unused assets & orphan scenes while keeping default character expressions and retry cutscenes", () => {
    const bundle: StoryBundle = {
      project: {
        schemaVersion: "0.2.0",
        id: "treeshake-test",
        title: "TreeShake",
        locale: "ko-KR",
        rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
        variables: {},
        assets: {
          backgrounds: {
            bg_used: { path: "assets/bg/used.svg" },
            bg_unused: { path: "assets/bg/unused.svg" }
          },
          characters: {
            hero: {
              name: "주인공",
              defaultExpression: "default",
              expressions: {
                default: { path: "assets/char/hero_default.svg" },
                smile: { path: "assets/char/hero_smile.svg" },
                unused_cry: { path: "assets/char/hero_cry.svg" }
              }
            },
            ghost_char: {
              name: "미사용",
              expressions: { default: { path: "assets/char/ghost.svg" } }
            }
          },
          cutscenes: {
            cg_used: { path: "assets/cg/used.svg" },
            cg_retry: { path: "assets/cg/retry.svg" },
            cg_unused: { path: "assets/cg/unused.svg" }
          },
          audio: {
            bgm_used: { src: ["assets/audio/used.ogg"], kind: "bgm" },
            sfx_synth: { src: ["synth:beep"], kind: "sfx" },
            bgm_unused: { src: ["assets/audio/unused.ogg"], kind: "bgm" }
          }
        }
      },
      graph: {
        schemaVersion: "0.2.0",
        startNodeId: "b1",
        nodes: [
          {
            id: "b1",
            type: "branch",
            title: "분기",
            prompt: "?",
            stageSnapshot: { bg: "bg_used", bgm: "bgm_used" },
            choices: [{ id: "c1", text: "함정", targetNodeId: "go1" }]
          },
          {
            id: "go1",
            type: "ending",
            endingType: "game_over",
            endingCode: "GO_1",
            title: "사망",
            sceneRef: "scenes/go1.json",
            onRetryFromGameOver: { sceneRef: "scenes/go1_retry.json", playMode: "once" }
          }
        ]
      },
      scenes: {
        "scenes/go1.json": {
          id: "go1",
          beats: [
            {
              type: "vn",
              speaker: "주인공",
              speakerCharacterId: "hero",
              characters: [{ id: "hero", expression: "smile", slot: "center" }],
              sfx: "sfx_synth",
              text: "안녕"
            },
            { type: "cutscene", mode: "fullscreen_cg", image: "cg_used" }
          ]
        },
        "scenes/go1_retry.json": {
          id: "go1_retry",
          beats: [{ type: "cutscene", mode: "fullscreen_cg", image: "cg_retry" }]
        },
        "scenes/orphan.json": {
          id: "orphan",
          beats: [{ type: "vn", bg: "bg_unused", text: "고아 씬" }]
        }
      }
    };

    const report = analyzeRequiredAssets(bundle);
    expect(report.orphanSceneRefs).toEqual(["scenes/orphan.json"]);
    expect(report.requiredAssetFiles).toEqual([
      "assets/audio/used.ogg",
      "assets/bg/used.svg",
      "assets/cg/retry.svg",
      "assets/cg/used.svg",
      "assets/char/hero_default.svg",
      "assets/char/hero_smile.svg"
    ]);
    expect(report.unusedAssetFiles).toEqual([
      "assets/audio/unused.ogg",
      "assets/bg/unused.svg",
      "assets/cg/unused.svg",
      "assets/char/ghost.svg",
      "assets/char/hero_cry.svg"
    ]);

    const { bundle: pruned } = pruneBundleForExport(bundle);
    expect(Object.keys(pruned.scenes).sort()).toEqual([
      "scenes/go1.json",
      "scenes/go1_retry.json"
    ]);
    expect(Object.keys(pruned.project.assets.backgrounds)).toEqual(["bg_used"]);
    expect(Object.keys(pruned.project.assets.characters)).toEqual(["hero"]);
    expect(Object.keys(pruned.project.assets.characters.hero!.expressions).sort()).toEqual([
      "default",
      "smile"
    ]);
    expect(validateBundle(pruned).valid).toBe(true);
  });
});
