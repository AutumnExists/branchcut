import { describe, expect, it } from "vitest";
import {
  createInitialState,
  getCurrentBeat,
  step,
  type StoryBundle
} from "../index.js";

function makeBundle(): StoryBundle {
  return {
    project: {
      schemaVersion: "0.1.0",
      id: "test-game",
      title: "Test Escape",
      locale: "ko-KR",
      rewind: {
        allowGameOverRetry: true,
        unlockFlowchartOnFirstEnding: true
      },
      assets: {
        backgrounds: {
          bg_hall: "assets/bg/hall.png",
          bg_stairs: "assets/bg/stairs.png",
          bg_trap: "assets/bg/trap.png"
        },
        characters: {
          mina: {
            name: "미나",
            expressions: {
              neutral: "assets/char/mina_neutral.png",
              panic: "assets/char/mina_panic.png"
            }
          }
        },
        cutscenes: {
          cg_p1: "assets/cg/p1.png",
          cg_p2: "assets/cg/p2.png",
          cg_end: "assets/cg/end.png"
        },
        audio: {
          bgm_alarm: "assets/audio/alarm.ogg",
          bgm_calm: "assets/audio/calm.ogg",
          sfx_snap: "assets/audio/snap.ogg"
        }
      },
      variables: {}
    },
    graph: {
      schemaVersion: "0.1.0",
      startNodeId: "s_intro",
      nodes: [
        {
          id: "s_intro",
          type: "scene",
          title: "도입",
          sceneRef: "scenes/intro.json",
          nextNodeId: "b_first"
        },
        {
          id: "b_first",
          type: "branch",
          title: "첫 번째 분기",
          prompt: "어디로 갈까?",
          choices: [
            { id: "c_trap", text: "함정", targetNodeId: "e_trap" },
            { id: "c_stairs", text: "계단", targetNodeId: "s_stairs" },
            { id: "c_loop", text: "다시 살펴본다", targetNodeId: "s_intro" }
          ]
        },
        {
          id: "s_stairs",
          type: "scene",
          title: "계단",
          sceneRef: "scenes/stairs.json",
          nextNodeId: "e_true"
        },
        {
          id: "e_trap",
          type: "ending",
          endingType: "game_over",
          endingCode: "TRAP_01",
          title: "함정 사망",
          sceneRef: "scenes/trap.json"
        },
        {
          id: "e_true",
          type: "ending",
          endingType: "ending",
          endingCode: "END_01",
          title: "생존 엔딩",
          sceneRef: "scenes/end.json"
        }
      ]
    },
    scenes: {
      "scenes/intro.json": {
        id: "intro",
        beats: [
          {
            type: "vn",
            bg: "bg_hall",
            bgm: "bgm_alarm",
            speaker: "미나",
            characters: [{ id: "mina", expression: "panic", slot: "center" }],
            text: "지진이다!"
          },
          {
            type: "wait",
            durationMs: 400
          }
        ]
      },
      "scenes/stairs.json": {
        id: "stairs",
        beats: [
          {
            type: "vn",
            bg: "bg_stairs",
            bgm: "bgm_calm",
            text: "계단으로 내려왔다."
          }
        ]
      },
      "scenes/trap.json": {
        id: "trap",
        beats: [
          {
            type: "vn",
            bg: "bg_trap",
            text: "바닥이 무너진다!"
          },
          {
            type: "cutscene",
            mode: "panel_sequence",
            transition: "shake",
            sfx: "sfx_snap",
            panels: [
              { image: "cg_p1", layout: "top", caption: "패널 1" },
              { image: "cg_p2", layout: "bottom", caption: "패널 2" }
            ]
          }
        ]
      },
      "scenes/end.json": {
        id: "end",
        beats: [
          {
            type: "cutscene",
            mode: "fullscreen_cg",
            image: "cg_end",
            transition: "fade",
            caption: "탈출 성공!"
          }
        ]
      }
    }
  };
}

describe("@branchcut/core engine", () => {
  it("plays VN + wait -> branch -> panel_sequence game_over -> rewinds to branch with exact stage restored", () => {
    const bundle = makeBundle();
    let res = step(bundle, createInitialState(bundle), { type: "START" });
    expect(res.state.run.phase).toBe("playing_scene");
    expect(res.state.run.stage.bg).toBe("bg_hall");
    expect(res.state.run.stage.bgm).toBe("bgm_alarm");
    expect(res.events.some((e) => e.type === "AUDIO_BGM_PLAY" && e.assetId === "bgm_alarm")).toBe(true);

    // Beat 1: wait
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.events.some((e) => e.type === "WAIT_REQUESTED" && e.durationMs === 400)).toBe(true);

    // Next node: branch_choice
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.state.run.phase).toBe("branch_choice");
    expect(res.state.run.currentNodeId).toBe("b_first");

    // Choose trap
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "c_trap" });
    expect(res.state.run.phase).toBe("playing_scene");
    expect(res.state.run.currentNodeId).toBe("e_trap");
    expect(res.state.run.stage.bg).toBe("bg_trap");
    expect(res.state.meta.selectedChoiceIds).toContain("c_trap");

    // Advance to panel_sequence subStep 0
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.state.run.currentBeatIndex).toBe(1);
    expect(res.state.run.currentSubStepIndex).toBe(0);
    expect(res.events.some((e) => e.type === "TRANSITION_TRIGGERED" && e.transition === "shake")).toBe(true);
    expect(res.events.some((e) => e.type === "AUDIO_SFX_PLAY" && e.assetId === "sfx_snap")).toBe(true);
    expect(getCurrentBeat(bundle, res.state)?.type).toBe("cutscene");

    // Advance to panel_sequence subStep 1 (must NOT re-fire sfx/transition)
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.state.run.currentBeatIndex).toBe(1);
    expect(res.state.run.currentSubStepIndex).toBe(1);
    expect(res.events.some((e) => e.type === "AUDIO_SFX_PLAY")).toBe(false);

    // Final advance enters game_over
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.state.run.phase).toBe("game_over");
    expect(res.state.run.activeEndingCode).toBe("TRAP_01");
    expect(res.state.meta.gameOverCount).toBe(1);
    expect(res.state.meta.unlockedFlowchart).toBe(false);

    // Flowchart jump must still be locked
    const lockedJump = step(bundle, res.state, { type: "JUMP_TO_NODE", nodeId: "b_first" });
    expect(lockedJump.events.some((e) => e.type === "ERROR" && e.code === "FLOWCHART_LOCKED")).toBe(true);

    // Rewind to last branch: restores bg_hall & characters, preserves meta.gameOverCount
    res = step(bundle, res.state, { type: "RETRY_LAST_BRANCH" });
    expect(res.state.run.phase).toBe("branch_choice");
    expect(res.state.run.currentNodeId).toBe("b_first");
    expect(res.state.run.stage.bg).toBe("bg_hall");
    expect(res.state.run.stage.characters).toEqual([
      { id: "mina", expression: "panic", slot: "center" }
    ]);
    expect(res.state.meta.gameOverCount).toBe(1);
    expect(res.state.meta.selectedChoiceIds).toContain("c_trap");
  });

  it("unlocks flowchart on first story ending and allows jumping to visited branch with stage restored", () => {
    const bundle = makeBundle();
    let res = step(bundle, createInitialState(bundle), { type: "START" });
    res = step(bundle, res.state, { type: "ADVANCE" }); // wait
    res = step(bundle, res.state, { type: "ADVANCE" }); // branch
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "c_stairs" });
    res = step(bundle, res.state, { type: "ADVANCE" }); // end_true beat 0
    res = step(bundle, res.state, { type: "ADVANCE" }); // story_ending

    expect(res.state.run.phase).toBe("story_ending");
    expect(res.state.meta.unlockedFlowchart).toBe(true);
    expect(res.state.meta.unlockedEndings).toEqual(["END_01"]);
    expect(
      res.events.some(
        (e) => e.type === "ENDING_UNLOCKED" && e.newlyUnlocked && e.flowchartUnlockedNow
      )
    ).toBe(true);

    // Jump back to b_first from story_ending: BGM must switch from bgm_calm back to bgm_alarm
    res = step(bundle, res.state, { type: "JUMP_TO_NODE", nodeId: "b_first" });
    expect(res.state.run.phase).toBe("branch_choice");
    expect(res.state.run.currentNodeId).toBe("b_first");
    expect(res.state.run.stage.bg).toBe("bg_hall");
    expect(res.state.run.stage.bgm).toBe("bgm_alarm");
    expect(
      res.events.some((e) => e.type === "AUDIO_BGM_PLAY" && e.assetId === "bgm_alarm")
    ).toBe(true);

    // Replay a seen story ending from the branch map: plays its sequence again, no duplicate unlock
    res = step(bundle, res.state, { type: "JUMP_TO_NODE", nodeId: "e_true" });
    expect(res.state.run.currentNodeId).toBe("e_true");
    expect(res.state.run.phase).toBe("playing_scene");
    res = step(bundle, res.state, { type: "ADVANCE" });
    expect(res.state.run.phase).toBe("story_ending");
    expect(res.state.meta.unlockedEndings).toEqual(["END_01"]);
  });

  it("refuses jumping to game-over endings and unvisited endings", () => {
    const bundle = makeBundle();
    let res = step(bundle, createInitialState(bundle), { type: "START" });
    res = step(bundle, res.state, { type: "ADVANCE" });
    res = step(bundle, res.state, { type: "ADVANCE" });
    res = step(bundle, res.state, { type: "CHOOSE", choiceId: "c_trap" });
    res.state.meta.unlockedFlowchart = true;

    const trap = step(bundle, res.state, { type: "JUMP_TO_NODE", nodeId: "e_trap" });
    expect(trap.events.some((e) => e.type === "ERROR" && e.code === "NODE_NOT_JUMPABLE")).toBe(true);
    const unseen = step(bundle, res.state, { type: "JUMP_TO_NODE", nodeId: "e_true" });
    expect(unseen.events.some((e) => e.type === "ERROR" && e.code === "NODE_NOT_VISITED")).toBe(true);
  });

  it("normalizes branchStack on intentional timeloop re-entry without unbounded growth", () => {
    const bundle = makeBundle();
    let res = step(bundle, createInitialState(bundle), { type: "START" });
    for (let cycle = 0; cycle < 5; cycle++) {
      res = step(bundle, res.state, { type: "ADVANCE" }); // wait
      res = step(bundle, res.state, { type: "ADVANCE" }); // b_first
      res = step(bundle, res.state, { type: "CHOOSE", choiceId: "c_loop" }); // back to s_intro
    }
    expect(res.state.run.branchStack.length).toBe(1);
    expect(res.state.run.branchStack[0]?.branchNodeId).toBe("b_first");
  });

  it("safely falls back to startNodeId when game_over has no preceding branch", () => {
    const bundle = makeBundle();
    bundle.graph.nodes[0] = {
      id: "s_intro",
      type: "scene",
      title: "도입",
      sceneRef: "scenes/intro.json",
      nextNodeId: "e_trap"
    };
    let res = step(bundle, createInitialState(bundle), { type: "START" });
    res = step(bundle, res.state, { type: "ADVANCE" }); // wait
    res = step(bundle, res.state, { type: "ADVANCE" }); // e_trap beat 0
    res = step(bundle, res.state, { type: "ADVANCE" }); // panel 0
    res = step(bundle, res.state, { type: "ADVANCE" }); // panel 1
    res = step(bundle, res.state, { type: "ADVANCE" }); // game_over
    expect(res.state.run.phase).toBe("game_over");

    res = step(bundle, res.state, { type: "RETRY_LAST_BRANCH" });
    expect(res.state.run.phase).toBe("playing_scene");
    expect(res.state.run.currentNodeId).toBe("s_intro");
  });
});
