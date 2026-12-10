import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BrowserStorageAdapter,
  createInitialState,
  migrateBundle,
  resumeFromRun,
  step,
  type EngineCommand,
  type EngineState,
  type KeyValueStorageLike,
  type StepResult,
  type StoryBundle
} from "../index.js";

/** A localStorage stand-in: values only ever exist as JSON strings, like the real one. */
function memoryBacking(): KeyValueStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k)
  };
}

/** Mirrors BranchCutPlayer's persistence: META_SAVE_REQUIRED -> saveMeta, every step -> saveRun. */
class SavingSession {
  state: EngineState;
  constructor(
    readonly bundle: StoryBundle,
    readonly storage: BrowserStorageAdapter,
    start?: StepResult | null
  ) {
    const res =
      start ??
      step(bundle, createInitialState(bundle, storage.loadMeta(bundle.project.id)), {
        type: "START"
      });
    this.state = res.state;
    this.persist(res);
  }
  dispatch(command: EngineCommand): StepResult {
    const res = step(this.bundle, this.state, command);
    this.state = res.state;
    this.persist(res);
    return res;
  }
  private persist(res: StepResult) {
    this.storage.saveRun(this.bundle.project.id, res.state.run);
    for (const ev of res.events) if (ev.type === "META_SAVE_REQUIRED") this.storage.saveMeta(ev.meta);
  }
}

function makeBundle(): StoryBundle {
  return {
    project: {
      schemaVersion: "0.2.0",
      id: "save-unit",
      title: "Save Unit",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: {
        backgrounds: { bg_room: "assets/bg/room.png", bg_hall: "assets/bg/hall.png" },
        characters: {},
        cutscenes: {},
        audio: { bgm_calm: "assets/audio/calm.mp3" }
      },
      variables: {
        hp: { label: "체력", type: "int", defaultValue: 50, min: 0, max: 100, scope: "run" },
        luck: { label: "행운", type: "int", defaultValue: 0, min: 0, max: 100, scope: "run" }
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
          sceneRef: "scenes/intro.json",
          nextNodeId: "b1",
          effects: [{ variableId: "luck", op: "add", value: 5, applyPolicy: "always" }]
        },
        {
          id: "b1",
          type: "branch",
          title: "첫 분기",
          prompt: "어디로?",
          effects: [{ variableId: "hp", op: "sub", value: 10, applyPolicy: "always" }],
          choices: [
            { id: "c_hall", text: "복도", targetNodeId: "s2" },
            { id: "c_trap", text: "창문", targetNodeId: "e_trap" }
          ]
        },
        {
          id: "s2",
          type: "scene",
          title: "복도",
          sceneRef: "scenes/hall.json",
          nextNodeId: "b2",
          effects: [{ variableId: "luck", op: "add", value: 3, applyPolicy: "always" }]
        },
        {
          id: "b2",
          type: "branch",
          title: "두 번째 분기",
          prompt: "문은?",
          choices: [
            { id: "c_win", text: "연다", targetNodeId: "e_win" },
            { id: "c_trap2", text: "부순다", targetNodeId: "e_trap" },
            { id: "c_back", text: "되돌아간다", targetNodeId: "s1" }
          ]
        },
        {
          id: "e_trap",
          type: "ending",
          endingType: "game_over",
          endingCode: "T1",
          title: "함정",
          sceneRef: "scenes/short.json"
        },
        {
          id: "e_win",
          type: "ending",
          endingType: "ending",
          endingCode: "W1",
          title: "탈출",
          sceneRef: "scenes/short.json"
        }
      ]
    },
    scenes: {
      "scenes/intro.json": {
        id: "intro",
        beats: [{ type: "vn", text: "방이다", bg: "bg_room", bgm: "bgm_calm" }]
      },
      "scenes/hall.json": {
        id: "hall",
        beats: [
          { type: "vn", text: "복도다", bg: "bg_hall" },
          { type: "vn", text: "문이 보인다" }
        ]
      },
      "scenes/short.json": { id: "short", beats: [{ type: "vn", text: "끝" }] }
    }
  };
}

function loadDemo(): StoryBundle {
  const dir = path.resolve(__dirname, "../../../../samples/demo-escape");
  const read = (f: string) => JSON.parse(readFileSync(path.join(dir, f), "utf-8"));
  const scenes: Record<string, unknown> = {};
  for (const f of readdirSync(path.join(dir, "scenes"))) {
    if (f.endsWith(".json")) scenes[`scenes/${f}`] = read(`scenes/${f}`);
  }
  return migrateBundle({ project: read("project.json"), graph: read("graph.json"), scenes });
}

/** Reopening the game: a new adapter over the same backing store. */
function reopen(backing: KeyValueStorageLike, bundle: StoryBundle) {
  const storage = new BrowserStorageAdapter(backing, "bc_game");
  const id = bundle.project.id;
  return { storage, meta: storage.loadMeta(id), run: storage.loadRun(id) };
}

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v));

describe("save / load and continue", () => {
  it("continues at the last branch passed, with that branch's arrival parameters and stage", () => {
    const bundle = makeBundle();
    const backing = memoryBacking();
    const s = new SavingSession(bundle, new BrowserStorageAdapter(backing, "bc_game"));
    s.dispatch({ type: "ADVANCE" }); // -> b1: luck 5, hp 40 (b1 effect)
    expect(s.state.run.variables).toEqual({ hp: 40, luck: 5 });
    s.dispatch({ type: "CHOOSE", choiceId: "c_hall" }); // s2 beat 0, luck 8
    s.dispatch({ type: "ADVANCE" }); // s2 beat 1
    expect(s.state.run.currentNodeId).toBe("s2");
    expect(s.state.run.variables).toEqual({ hp: 40, luck: 8 });

    const saved = reopen(backing, bundle);
    const res = resumeFromRun(bundle, saved.meta, saved.run)!;
    expect(res).not.toBeNull();
    expect(res.state.run.phase).toBe("branch_choice");
    expect(res.state.run.currentNodeId).toBe("b1");
    // b1's hp -10 is not applied a second time
    expect(res.state.run.variables).toEqual({ hp: 40, luck: 5 });
    expect(res.state.run.branchStack).toEqual([]);
    expect(res.state.run.stage.bg).toBe("bg_room");
    expect(res.state.run.stage.bgm).toBe("bgm_calm");
    expect(res.events).toContainEqual({ type: "AUDIO_BGM_PLAY", assetId: "bgm_calm" });
    expect(res.events.some((e) => e.type === "BRANCH_ENTERED" && e.nodeId === "b1")).toBe(true);
    // meta is exactly what was saved, nothing lost or added
    expect(res.state.meta).toEqual(json(s.state.meta));
    expect(res.state.meta.visitedNodeIds).toEqual(["s1", "b1", "s2"]);
    expect(res.state.meta.selectedChoiceIds).toEqual(["c_hall"]);

    // the resumed run plays on normally
    const r2 = step(bundle, res.state, { type: "CHOOSE", choiceId: "c_hall" });
    expect(r2.state.run.variables).toEqual({ hp: 40, luck: 8 });
  });

  it("continues at the branch the player was choosing at, keeping the earlier branch history", () => {
    const bundle = makeBundle();
    const backing = memoryBacking();
    const s = new SavingSession(bundle, new BrowserStorageAdapter(backing, "bc_game"));
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "CHOOSE", choiceId: "c_hall" });
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "ADVANCE" }); // -> b2
    expect(s.state.run.phase).toBe("branch_choice");

    const saved = reopen(backing, bundle);
    const res = resumeFromRun(bundle, saved.meta, saved.run)!;
    expect(res.state.run.currentNodeId).toBe("b2");
    expect(res.state.run.variables).toEqual({ hp: 40, luck: 8 });
    expect(res.state.run.stage.bg).toBe("bg_hall");
    expect(res.state.run.branchStack.map((f) => f.branchNodeId)).toEqual(["b1"]);

    // game over after continuing still retries to b2 with the same parameters
    let r = step(bundle, res.state, { type: "CHOOSE", choiceId: "c_trap2" });
    r = step(bundle, r.state, { type: "ADVANCE" });
    expect(r.state.run.phase).toBe("game_over");
    r = step(bundle, r.state, { type: "RETRY_LAST_BRANCH" });
    expect(r.state.run.currentNodeId).toBe("b2");
    expect(r.state.run.variables).toEqual({ hp: 40, luck: 8 });
  });

  it("after a game over, continue goes back to the branch that led there and the count is kept", () => {
    const bundle = makeBundle();
    const backing = memoryBacking();
    const s = new SavingSession(bundle, new BrowserStorageAdapter(backing, "bc_game"));
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "CHOOSE", choiceId: "c_trap" });
    s.dispatch({ type: "ADVANCE" });
    expect(s.state.run.phase).toBe("game_over");

    const saved = reopen(backing, bundle);
    expect(saved.meta?.gameOverCount).toBe(1);
    const res = resumeFromRun(bundle, saved.meta, saved.run)!;
    expect(res.state.run.currentNodeId).toBe("b1");
    expect(res.state.run.variables).toEqual({ hp: 40, luck: 5 });
    expect(res.state.meta.gameOverCount).toBe(1);
  });

  it("has nothing to continue before the first branch, after an ending, or from a broken save", () => {
    const bundle = makeBundle();
    const backing = memoryBacking();
    const s = new SavingSession(bundle, new BrowserStorageAdapter(backing, "bc_game"));
    expect(resumeFromRun(bundle, null, reopen(backing, bundle).run)).toBeNull(); // still in s1

    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "CHOOSE", choiceId: "c_hall" });
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "CHOOSE", choiceId: "c_win" });
    s.dispatch({ type: "ADVANCE" });
    expect(s.state.run.phase).toBe("story_ending");
    const saved = reopen(backing, bundle);
    expect(resumeFromRun(bundle, saved.meta, saved.run)).toBeNull();
    expect(saved.meta?.unlockedEndings).toEqual(["W1"]);
    expect(saved.meta?.unlockedFlowchart).toBe(true);

    expect(resumeFromRun(bundle, null, null)).toBeNull();
    // a save from an older build whose branch no longer exists
    const stale = json(s.state.run);
    stale.phase = "branch_choice";
    stale.currentNodeId = "deleted_branch";
    expect(resumeFromRun(bundle, null, stale)).toBeNull();
    // unreadable storage
    backing.setItem("bc_game:save-unit:run:v1", "{not json");
    expect(reopen(backing, bundle).run).toBeNull();
  });

  it("a branch-map jump from the title restores the parameters recorded at that branch", () => {
    const bundle = makeBundle();
    const backing = memoryBacking();
    const s = new SavingSession(bundle, new BrowserStorageAdapter(backing, "bc_game"));
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "CHOOSE", choiceId: "c_hall" });
    s.dispatch({ type: "ADVANCE" });
    s.dispatch({ type: "ADVANCE" }); // b2
    s.dispatch({ type: "CHOOSE", choiceId: "c_win" });
    s.dispatch({ type: "ADVANCE" }); // ending -> flowchart unlocked

    const { meta } = reopen(backing, bundle);
    expect(meta?.branchSnapshots.b2?.variables).toEqual({ hp: 40, luck: 8 });
    const res = step(bundle, createInitialState(bundle, meta), { type: "JUMP_TO_NODE", nodeId: "b2" });
    expect(res.state.run.currentNodeId).toBe("b2");
    expect(res.state.run.variables).toEqual({ hp: 40, luck: 8 });

    // replaying an ending from the title does not double-count it
    const replay = step(bundle, createInitialState(bundle, meta), {
      type: "JUMP_TO_NODE",
      nodeId: "e_win"
    });
    const done = step(bundle, replay.state, { type: "ADVANCE" });
    expect(done.state.run.phase).toBe("story_ending");
    expect(done.state.meta.unlockedEndings).toEqual(["W1"]);
  });

  it.each([
    ["unit bundle", makeBundle],
    ["samples/demo-escape", loadDemo]
  ])("the saved meta always equals the live meta, across reloads (%s)", (_name, make) => {
    const bundle = make();
    const id = bundle.project.id;
    const backing = memoryBacking();
    let seed = 12345;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    let s = new SavingSession(bundle, new BrowserStorageAdapter(backing, "bc_game"));
    let reloads = 0;
    let resumes = 0;

    for (let i = 0; i < 1500; i++) {
      const { phase, currentNodeId } = s.state.run;
      const node = bundle.graph.nodes.find((n) => n.id === currentNodeId);
      let cmd: EngineCommand = { type: "ADVANCE" };
      if (phase === "branch_choice" && node?.type === "branch") {
        cmd = { type: "CHOOSE", choiceId: node.choices[rand(node.choices.length)]!.id };
      } else if (phase === "game_over") {
        cmd = rand(3) === 0 ? { type: "RESET_RUN" } : { type: "RETRY_LAST_BRANCH" };
      } else if (phase === "story_ending") {
        const branches = s.state.meta.visitedNodeIds.filter(
          (v) => bundle.graph.nodes.find((n) => n.id === v)?.type === "branch"
        );
        cmd =
          branches.length && rand(2) === 0
            ? { type: "JUMP_TO_NODE", nodeId: branches[rand(branches.length)]! }
            : { type: "RESET_RUN" };
      }
      s.dispatch(cmd);
      expect(s.storage.loadMeta(id)).toEqual(json(s.state.meta));

      if (rand(40) === 0) {
        // quit and reopen: continue if possible, otherwise start a new game
        reloads++;
        const saved = reopen(backing, bundle);
        expect(saved.meta).toEqual(json(s.state.meta));
        const resumed = resumeFromRun(bundle, saved.meta, saved.run);
        if (resumed) resumes++;
        s = new SavingSession(bundle, saved.storage, resumed);
        expect(s.state.meta).toEqual(json(saved.meta));
      }
    }
    expect(reloads).toBeGreaterThan(10);
    expect(resumes).toBeGreaterThan(0);
    expect(s.state.meta.unlockedEndings.length).toBeGreaterThan(0);
  });
});
