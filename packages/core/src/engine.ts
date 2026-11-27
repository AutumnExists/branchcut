import {
  cloneStage,
  createEmptyStage,
  mergeStageSnapshot,
  reduceStageWithBeat,
  resolveStaticStageAtNode
} from "./stage.js";
import {
  SCHEMA_VERSION,
  type Beat,
  type EngineCommand,
  type EngineState,
  type GraphNode,
  type MetaSave,
  type ProjectConfig,
  type RunSession,
  type RuntimeEvent,
  type StageState,
  type StepResult,
  type StoryBundle
} from "./types.js";

const MAX_IMMEDIATE_HOPS = 64;

export function createInitialMeta(project: ProjectConfig): MetaSave {
  return {
    schemaVersion: SCHEMA_VERSION,
    projectId: project.id,
    unlockedFlowchart: false,
    visitedNodeIds: [],
    selectedChoiceIds: [],
    unlockedEndings: [],
    gameOverCount: 0
  };
}

export function createInitialRun(bundle: StoryBundle): RunSession {
  return {
    phase: "idle",
    currentNodeId: bundle.graph.startNodeId,
    currentBeatIndex: 0,
    currentSubStepIndex: 0,
    stage: createEmptyStage(),
    branchStack: [],
    variables: { ...bundle.project.variables },
    activeEndingNodeId: null,
    activeEndingCode: null
  };
}

export function createInitialState(
  bundle: StoryBundle,
  existingMeta?: MetaSave | null
): EngineState {
  const meta: MetaSave = existingMeta
    ? {
        schemaVersion: existingMeta.schemaVersion || SCHEMA_VERSION,
        projectId: bundle.project.id,
        unlockedFlowchart: Boolean(existingMeta.unlockedFlowchart),
        visitedNodeIds: [...new Set(existingMeta.visitedNodeIds)],
        selectedChoiceIds: [...new Set(existingMeta.selectedChoiceIds)],
        unlockedEndings: [...new Set(existingMeta.unlockedEndings)],
        gameOverCount: Math.max(0, existingMeta.gameOverCount || 0)
      }
    : createInitialMeta(bundle.project);

  return {
    run: createInitialRun(bundle),
    meta
  };
}

function cloneEngineState(state: EngineState): EngineState {
  return {
    run: {
      phase: state.run.phase,
      currentNodeId: state.run.currentNodeId,
      currentBeatIndex: state.run.currentBeatIndex,
      currentSubStepIndex: state.run.currentSubStepIndex,
      stage: cloneStage(state.run.stage),
      branchStack: state.run.branchStack.map((frame) => ({
        branchNodeId: frame.branchNodeId,
        chosenChoiceId: frame.chosenChoiceId,
        stageSnapshot: cloneStage(frame.stageSnapshot),
        variablesSnapshot: { ...frame.variablesSnapshot }
      })),
      variables: { ...state.run.variables },
      activeEndingNodeId: state.run.activeEndingNodeId,
      activeEndingCode: state.run.activeEndingCode
    },
    meta: {
      schemaVersion: state.meta.schemaVersion,
      projectId: state.meta.projectId,
      unlockedFlowchart: state.meta.unlockedFlowchart,
      visitedNodeIds: [...state.meta.visitedNodeIds],
      selectedChoiceIds: [...state.meta.selectedChoiceIds],
      unlockedEndings: [...state.meta.unlockedEndings],
      gameOverCount: state.meta.gameOverCount
    }
  };
}

function findNode(bundle: StoryBundle, nodeId: string): GraphNode | undefined {
  return bundle.graph.nodes.find((n) => n.id === nodeId);
}

function addUnique(list: string[], value: string): boolean {
  if (list.includes(value)) return false;
  list.push(value);
  return true;
}

function emitBgmSync(
  prevBgm: string | null,
  nextBgm: string | null,
  events: RuntimeEvent[],
  fadeMs?: number
): void {
  if (prevBgm === nextBgm) return;
  if (nextBgm === null) {
    events.push({ type: "AUDIO_BGM_STOP", fadeMs });
  } else {
    events.push({ type: "AUDIO_BGM_PLAY", assetId: nextBgm, fadeMs });
  }
}

function enterBeat(
  state: EngineState,
  nodeId: string,
  beatIndex: number,
  subStepIndex: number,
  beat: Beat,
  events: RuntimeEvent[]
): void {
  state.run.currentBeatIndex = beatIndex;
  state.run.currentSubStepIndex = subStepIndex;

  if (subStepIndex === 0) {
    const reduction = reduceStageWithBeat(state.run.stage, beat);
    state.run.stage = reduction.stage;
    if (reduction.stageChanged) {
      events.push({ type: "STAGE_CHANGED", stage: cloneStage(state.run.stage) });
    }
    if (reduction.bgmAction) {
      if (reduction.bgmAction.type === "play") {
        events.push({
          type: "AUDIO_BGM_PLAY",
          assetId: reduction.bgmAction.assetId,
          fadeMs: reduction.bgmAction.fadeMs
        });
      } else {
        events.push({
          type: "AUDIO_BGM_STOP",
          fadeMs: reduction.bgmAction.fadeMs
        });
      }
    }
    if (reduction.sfx) {
      events.push({ type: "AUDIO_SFX_PLAY", assetId: reduction.sfx });
    }
    if (beat.type === "cutscene" && beat.transition && beat.transition !== "none") {
      events.push({ type: "TRANSITION_TRIGGERED", transition: beat.transition });
    }
    if (beat.type === "wait") {
      events.push({ type: "WAIT_REQUESTED", durationMs: beat.durationMs });
    }
  }

  events.push({
    type: "BEAT_ENTERED",
    nodeId,
    beatIndex,
    subStepIndex,
    beat
  });
}

function finalizeEnding(
  bundle: StoryBundle,
  state: EngineState,
  node: Extract<GraphNode, { type: "ending" }>,
  events: RuntimeEvent[]
): void {
  state.run.activeEndingNodeId = node.id;
  state.run.activeEndingCode = node.endingCode;

  if (node.endingType === "game_over") {
    state.run.phase = "game_over";
    state.meta.gameOverCount += 1;
    events.push({
      type: "GAME_OVER_REACHED",
      nodeId: node.id,
      endingCode: node.endingCode,
      canRetryLastBranch: bundle.project.rewind.allowGameOverRetry
    });
    events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
  } else {
    state.run.phase = "story_ending";
    const newlyUnlocked = addUnique(state.meta.unlockedEndings, node.endingCode);
    let flowchartUnlockedNow = false;
    if (
      bundle.project.rewind.unlockFlowchartOnFirstEnding &&
      !state.meta.unlockedFlowchart
    ) {
      state.meta.unlockedFlowchart = true;
      flowchartUnlockedNow = true;
    }
    events.push({
      type: "ENDING_UNLOCKED",
      nodeId: node.id,
      endingCode: node.endingCode,
      newlyUnlocked,
      flowchartUnlockedNow
    });
    events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
  }
}

function enterNode(
  bundle: StoryBundle,
  state: EngineState,
  nodeId: string,
  events: RuntimeEvent[],
  depth = 0
): void {
  if (depth > MAX_IMMEDIATE_HOPS) {
    events.push({
      type: "ERROR",
      code: "INFINITE_LOOP_GUARD",
      message: `Exceeded ${MAX_IMMEDIATE_HOPS} immediate node transitions at '${nodeId}'.`
    });
    return;
  }

  const node = findNode(bundle, nodeId);
  if (!node) {
    events.push({
      type: "ERROR",
      code: "NODE_NOT_FOUND",
      message: `Node '${nodeId}' does not exist in graph.`
    });
    return;
  }

  state.run.currentNodeId = node.id;
  state.run.currentBeatIndex = 0;
  state.run.currentSubStepIndex = 0;
  state.run.activeEndingNodeId = null;
  state.run.activeEndingCode = null;

  const newlyVisited = addUnique(state.meta.visitedNodeIds, node.id);
  events.push({ type: "NODE_ENTERED", nodeId: node.id, nodeType: node.type });

  if (node.type === "scene") {
    if (newlyVisited) {
      events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
    }
    const scene = bundle.scenes[node.sceneRef];
    if (!scene || scene.beats.length === 0) {
      enterNode(bundle, state, node.nextNodeId, events, depth + 1);
      return;
    }
    state.run.phase = "playing_scene";
    enterBeat(state, node.id, 0, 0, scene.beats[0]!, events);
    return;
  }

  if (node.type === "branch") {
    const prevBgm = state.run.stage.bgm;
    const merged = mergeStageSnapshot(state.run.stage, node.stageSnapshot);
    state.run.stage = merged;
    state.run.phase = "branch_choice";

    events.push({ type: "STAGE_CHANGED", stage: cloneStage(merged) });
    emitBgmSync(prevBgm, merged.bgm, events);
    events.push({ type: "BRANCH_ENTERED", nodeId: node.id });
    if (newlyVisited) {
      events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
    }
    return;
  }

  // Ending node: play its ending/trap cutscene beats first if present, then finalize
  const endingScene = bundle.scenes[node.sceneRef];
  if (endingScene && endingScene.beats.length > 0) {
    if (newlyVisited) {
      events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
    }
    state.run.phase = "playing_scene";
    enterBeat(state, node.id, 0, 0, endingScene.beats[0]!, events);
  } else {
    finalizeEnding(bundle, state, node, events);
  }
}

/**
 * Helper: gets the currently active beat when in `playing_scene` phase.
 */
export function getCurrentBeat(
  bundle: StoryBundle,
  state: EngineState
): Beat | null {
  if (state.run.phase !== "playing_scene") return null;
  const node = findNode(bundle, state.run.currentNodeId);
  if (!node || (node.type !== "scene" && node.type !== "ending")) return null;
  const scene = bundle.scenes[node.sceneRef];
  if (!scene) return null;
  return scene.beats[state.run.currentBeatIndex] ?? null;
}

/**
 * Pure, synchronous, side-effect-free state transition function.
 * All audio, waits, transitions, and persistence are emitted as `events[]`
 * so both Web (React) and future Godot 4 runtimes execute identically.
 */
export function step(
  bundle: StoryBundle,
  prevState: EngineState,
  command: EngineCommand
): StepResult {
  const state = cloneEngineState(prevState);
  const events: RuntimeEvent[] = [];

  switch (command.type) {
    case "START": {
      const prevBgm = state.run.stage.bgm;
      state.run = createInitialRun(bundle);
      emitBgmSync(prevBgm, null, events);
      enterNode(bundle, state, bundle.graph.startNodeId, events);
      return { state, events };
    }

    case "RESET_RUN": {
      const prevBgm = state.run.stage.bgm;
      state.run = createInitialRun(bundle);
      emitBgmSync(prevBgm, null, events);
      enterNode(bundle, state, bundle.graph.startNodeId, events);
      return { state, events };
    }

    case "ADVANCE": {
      if (state.run.phase !== "playing_scene") {
        return { state, events };
      }
      const node = findNode(bundle, state.run.currentNodeId);
      if (!node || (node.type !== "scene" && node.type !== "ending")) {
        events.push({
          type: "ERROR",
          code: "INVALID_SCENE_NODE",
          message: `Cannot advance on node '${state.run.currentNodeId}'.`
        });
        return { state, events };
      }
      const scene = bundle.scenes[node.sceneRef];
      if (!scene) {
        events.push({
          type: "ERROR",
          code: "SCENE_NOT_FOUND",
          message: `Scene '${node.sceneRef}' not found.`
        });
        return { state, events };
      }

      const currentBeat = scene.beats[state.run.currentBeatIndex];
      if (
        currentBeat &&
        currentBeat.type === "cutscene" &&
        currentBeat.mode === "panel_sequence" &&
        state.run.currentSubStepIndex + 1 < currentBeat.panels.length
      ) {
        enterBeat(
          state,
          node.id,
          state.run.currentBeatIndex,
          state.run.currentSubStepIndex + 1,
          currentBeat,
          events
        );
        return { state, events };
      }

      const nextBeatIndex = state.run.currentBeatIndex + 1;
      if (nextBeatIndex < scene.beats.length) {
        enterBeat(state, node.id, nextBeatIndex, 0, scene.beats[nextBeatIndex]!, events);
        return { state, events };
      }

      // Scene finished
      if (node.type === "scene") {
        enterNode(bundle, state, node.nextNodeId, events);
      } else {
        finalizeEnding(bundle, state, node, events);
      }
      return { state, events };
    }

    case "CHOOSE": {
      if (state.run.phase !== "branch_choice") {
        events.push({
          type: "ERROR",
          code: "NOT_AT_BRANCH",
          message: "Cannot choose outside of branch_choice phase."
        });
        return { state, events };
      }
      const node = findNode(bundle, state.run.currentNodeId);
      if (!node || node.type !== "branch") {
        events.push({
          type: "ERROR",
          code: "BRANCH_NODE_MISSING",
          message: `Current node '${state.run.currentNodeId}' is not a branch.`
        });
        return { state, events };
      }
      const choice = node.choices.find((c) => c.id === command.choiceId);
      if (!choice) {
        events.push({
          type: "ERROR",
          code: "CHOICE_NOT_FOUND",
          message: `Choice '${command.choiceId}' not found on branch '${node.id}'.`
        });
        return { state, events };
      }

      // Normalize branchStack when re-entering an ancestor branch in a loop
      const existingIdx = state.run.branchStack.findIndex(
        (f) => f.branchNodeId === node.id
      );
      if (existingIdx !== -1) {
        state.run.branchStack = state.run.branchStack.slice(0, existingIdx);
      }

      state.run.branchStack.push({
        branchNodeId: node.id,
        chosenChoiceId: choice.id,
        stageSnapshot: cloneStage(state.run.stage),
        variablesSnapshot: { ...state.run.variables }
      });

      const choiceMarked = addUnique(state.meta.selectedChoiceIds, choice.id);
      if (choiceMarked) {
        events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
      }

      enterNode(bundle, state, choice.targetNodeId, events);
      return { state, events };
    }

    case "RETRY_LAST_BRANCH": {
      if (state.run.phase !== "game_over") {
        events.push({
          type: "ERROR",
          code: "NOT_IN_GAME_OVER",
          message: "RETRY_LAST_BRANCH is only valid during game_over phase."
        });
        return { state, events };
      }
      if (!bundle.project.rewind.allowGameOverRetry) {
        events.push({
          type: "ERROR",
          code: "RETRY_DISABLED",
          message: "Game over retry is disabled in project.rewind."
        });
        return { state, events };
      }

      const prevBgm = state.run.stage.bgm;
      const topFrame = state.run.branchStack.pop();
      if (!topFrame) {
        // Safe fallback per spec §4.2: game_over reached without preceding branch
        state.run = createInitialRun(bundle);
        emitBgmSync(prevBgm, null, events);
        enterNode(bundle, state, bundle.graph.startNodeId, events);
        return { state, events };
      }

      const branchNode = findNode(bundle, topFrame.branchNodeId);
      if (!branchNode || branchNode.type !== "branch") {
        state.run = createInitialRun(bundle);
        emitBgmSync(prevBgm, null, events);
        enterNode(bundle, state, bundle.graph.startNodeId, events);
        return { state, events };
      }

      state.run.currentNodeId = branchNode.id;
      state.run.currentBeatIndex = 0;
      state.run.currentSubStepIndex = 0;
      state.run.activeEndingNodeId = null;
      state.run.activeEndingCode = null;
      state.run.stage = cloneStage(topFrame.stageSnapshot);
      state.run.variables = { ...topFrame.variablesSnapshot };
      state.run.phase = "branch_choice";

      events.push({
        type: "NODE_ENTERED",
        nodeId: branchNode.id,
        nodeType: "branch"
      });
      events.push({
        type: "STAGE_CHANGED",
        stage: cloneStage(state.run.stage)
      });
      emitBgmSync(prevBgm, state.run.stage.bgm, events);
      events.push({ type: "BRANCH_ENTERED", nodeId: branchNode.id });
      return { state, events };
    }

    case "JUMP_TO_NODE": {
      const target = findNode(bundle, command.nodeId);
      if (!target) {
        events.push({
          type: "ERROR",
          code: "NODE_NOT_FOUND",
          message: `Target node '${command.nodeId}' does not exist.`
        });
        return { state, events };
      }

      if (!command.ignoreUnlockGate) {
        if (!state.meta.unlockedFlowchart) {
          events.push({
            type: "ERROR",
            code: "FLOWCHART_LOCKED",
            message: "Flowchart jump is locked until the first story ending."
          });
          return { state, events };
        }
        if (!state.meta.visitedNodeIds.includes(target.id)) {
          events.push({
            type: "ERROR",
            code: "NODE_NOT_VISITED",
            message: `Cannot jump to unvisited node '${target.id}'.`
          });
          return { state, events };
        }
        if (
          target.type !== "branch" &&
          target.id !== bundle.graph.startNodeId
        ) {
          events.push({
            type: "ERROR",
            code: "NODE_NOT_JUMPABLE",
            message: `Only visited branch nodes or the start node can be jumped to directly.`
          });
          return { state, events };
        }
      }

      const prevBgm = state.run.stage.bgm;
      const stackIdx = state.run.branchStack.findIndex(
        (f) => f.branchNodeId === target.id
      );

      let restoredStage: StageState;
      if (stackIdx !== -1) {
        const frame = state.run.branchStack[stackIdx]!;
        restoredStage = cloneStage(frame.stageSnapshot);
        state.run.variables = { ...frame.variablesSnapshot };
        state.run.branchStack = state.run.branchStack.slice(0, stackIdx);
      } else {
        restoredStage = resolveStaticStageAtNode(bundle, target.id);
        state.run.branchStack = [];
        state.run.variables = { ...bundle.project.variables };
      }

      state.run.stage = restoredStage;
      emitBgmSync(prevBgm, restoredStage.bgm, events);
      if (target.type !== "branch") {
        events.push({
          type: "STAGE_CHANGED",
          stage: cloneStage(restoredStage)
        });
      }
      enterNode(bundle, state, target.id, events);
      return { state, events };
    }
  }
}
