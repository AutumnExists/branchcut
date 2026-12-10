import {
  cloneStage,
  createEmptyStage,
  mergeStageSnapshot,
  reduceStageWithBeat,
  resolveStaticStageAtNode
} from "./stage.js";
import {
  applyNodeEffects,
  clampIntVariable,
  createInitialVariables,
  evaluateBranchChoices,
  evaluateConditionNode
} from "./variables.js";
import {
  SCHEMA_VERSION,
  type Beat,
  type BranchStackFrame,
  type BranchVariableSnapshot,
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
    gameOverCount: 0,
    playedRetryCutsceneBranchIds: [],
    playedRetryCutsceneGameOverIds: [],
    branchSnapshots: {}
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
    variables: createInitialVariables(bundle.project),
    lastVariableDeltas: {},
    appliedOnceEffectKeys: [],
    activeSceneRefOverride: null,
    pendingRetryBranchId: null,
    activeEndingNodeId: null,
    activeEndingCode: null
  };
}

function cloneBranchSnapshots(
  snapshots?: Record<string, BranchVariableSnapshot>
): Record<string, BranchVariableSnapshot> {
  const out: Record<string, BranchVariableSnapshot> = {};
  if (!snapshots) return out;
  for (const [k, v] of Object.entries(snapshots)) {
    out[k] = {
      variables: { ...v.variables },
      appliedOnceEffectKeys: [...(v.appliedOnceEffectKeys ?? [])]
    };
  }
  return out;
}

export function createInitialState(
  bundle: StoryBundle,
  existingMeta?: Partial<MetaSave> | null
): EngineState {
  const meta: MetaSave = existingMeta
    ? {
        schemaVersion: existingMeta.schemaVersion || SCHEMA_VERSION,
        projectId: bundle.project.id,
        unlockedFlowchart: Boolean(existingMeta.unlockedFlowchart),
        visitedNodeIds: [...new Set(existingMeta.visitedNodeIds ?? [])],
        selectedChoiceIds: [...new Set(existingMeta.selectedChoiceIds ?? [])],
        unlockedEndings: [...new Set(existingMeta.unlockedEndings ?? [])],
        gameOverCount: Math.max(0, existingMeta.gameOverCount || 0),
        playedRetryCutsceneBranchIds: [
          ...new Set(existingMeta.playedRetryCutsceneBranchIds ?? [])
        ],
        playedRetryCutsceneGameOverIds: [
          ...new Set(existingMeta.playedRetryCutsceneGameOverIds ?? [])
        ],
        branchSnapshots: cloneBranchSnapshots(existingMeta.branchSnapshots)
      }
    : createInitialMeta(bundle.project);

  return {
    run: createInitialRun(bundle),
    meta
  };
}

/**
 * Continue: rebuilds play at the last branch point of a saved RunSession.
 * The branch is the one being chosen at (or retried to), else the newest frame of the
 * branch stack; variables, once-effect keys and stage come from that branch's arrival,
 * and meta is kept as saved. Returns null when there is nothing to continue: no run,
 * a finished run, no branch passed yet, or a save that no longer fits the bundle.
 */
export function resumeFromRun(
  bundle: StoryBundle,
  meta: Partial<MetaSave> | null,
  saved: RunSession | null | undefined
): StepResult | null {
  if (!saved || typeof saved !== "object") return null;
  if (saved.phase === "idle" || saved.phase === "story_ending") return null;
  const stack = Array.isArray(saved.branchStack) ? saved.branchStack : [];

  let branchId: string;
  let stage: StageState | undefined;
  let variables: Record<string, number> | undefined;
  let onceKeys: string[] | undefined;
  let rest: BranchStackFrame[];
  const atBranchId =
    saved.pendingRetryBranchId ??
    (saved.phase === "branch_choice" ? saved.currentNodeId : null);
  if (atBranchId) {
    branchId = atBranchId;
    stage = saved.stage;
    variables = saved.variables;
    onceKeys = saved.appliedOnceEffectKeys;
    rest = stack;
  } else {
    const top = stack[stack.length - 1];
    if (!top) return null;
    branchId = top.branchNodeId;
    stage = top.stageSnapshot;
    variables = top.variablesSnapshot;
    onceKeys = top.appliedOnceEffectKeysSnapshot;
    rest = stack.slice(0, -1);
  }
  const node = findNode(bundle, branchId);
  if (!node || node.type !== "branch" || !stage || !variables) return null;

  const state = createInitialState(bundle, meta);
  state.run.currentNodeId = branchId;
  state.run.stage = cloneStage(stage);
  state.run.variables = { ...createInitialVariables(bundle.project), ...variables };
  state.run.appliedOnceEffectKeys = [...(onceKeys ?? [])];
  state.run.branchStack = rest.map((f) => ({
    branchNodeId: f.branchNodeId,
    chosenChoiceId: f.chosenChoiceId,
    stageSnapshot: cloneStage(f.stageSnapshot),
    variablesSnapshot: { ...f.variablesSnapshot },
    appliedOnceEffectKeysSnapshot: [...(f.appliedOnceEffectKeysSnapshot ?? [])]
  }));

  const events: RuntimeEvent[] = [];
  emitBgmSync(null, state.run.stage.bgm ?? null, events);
  events.push({ type: "VARIABLES_CHANGED", variables: { ...state.run.variables }, deltas: {} });
  // Same as a game-over retry: the branch's own effects were applied on the first arrival.
  enterNode(bundle, state, branchId, events, 0, { skipEffects: true, skipSnapshotWrite: true });
  return { state, events };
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
        variablesSnapshot: { ...frame.variablesSnapshot },
        appliedOnceEffectKeysSnapshot: [...frame.appliedOnceEffectKeysSnapshot]
      })),
      variables: { ...state.run.variables },
      lastVariableDeltas: { ...state.run.lastVariableDeltas },
      appliedOnceEffectKeys: [...state.run.appliedOnceEffectKeys],
      activeSceneRefOverride: state.run.activeSceneRefOverride,
      pendingRetryBranchId: state.run.pendingRetryBranchId,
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
      gameOverCount: state.meta.gameOverCount,
      playedRetryCutsceneBranchIds: [...state.meta.playedRetryCutsceneBranchIds],
      playedRetryCutsceneGameOverIds: [...state.meta.playedRetryCutsceneGameOverIds],
      branchSnapshots: cloneBranchSnapshots(state.meta.branchSnapshots)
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
    if (
      (beat.type === "cutscene" || beat.type === "vn") &&
      beat.transition &&
      beat.transition !== "none"
    ) {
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
  state.run.activeSceneRefOverride = null;
  state.run.pendingRetryBranchId = null;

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

function runEffectsOnEnter(
  bundle: StoryBundle,
  state: EngineState,
  node: GraphNode,
  events: RuntimeEvent[]
): void {
  if (!node.effects || node.effects.length === 0) return;
  const res = applyNodeEffects(
    bundle.project,
    state.run.variables,
    state.run.appliedOnceEffectKeys,
    node.id,
    node.effects
  );
  state.run.variables = res.variables;
  state.run.appliedOnceEffectKeys = res.appliedOnceEffectKeys;
  if (res.changed) {
    state.run.lastVariableDeltas = res.deltas;
    events.push({
      type: "VARIABLES_CHANGED",
      variables: { ...state.run.variables },
      deltas: { ...res.deltas }
    });
  }
}

function enterNode(
  bundle: StoryBundle,
  state: EngineState,
  nodeId: string,
  events: RuntimeEvent[],
  depth = 0,
  options?: { skipEffects?: boolean; skipSnapshotWrite?: boolean }
): void {
  if (depth >= MAX_IMMEDIATE_HOPS) {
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
  state.run.activeSceneRefOverride = null;
  state.run.pendingRetryBranchId = null;
  state.run.activeEndingNodeId = null;
  state.run.activeEndingCode = null;

  const newlyVisited = addUnique(state.meta.visitedNodeIds, node.id);
  events.push({ type: "NODE_ENTERED", nodeId: node.id, nodeType: node.type });

  if (!options?.skipEffects) {
    runEffectsOnEnter(bundle, state, node, events);
  }

  if (node.type === "condition") {
    if (newlyVisited) {
      events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
    }
    const evalRes = evaluateConditionNode(node, state.run.variables);
    events.push({
      type: "CONDITION_EVALUATED",
      nodeId: node.id,
      matchedRuleId: evalRes.matchedRuleId,
      targetNodeId: evalRes.targetNodeId
    });
    enterNode(bundle, state, evalRes.targetNodeId, events, depth + 1);
    return;
  }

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

    // Record most recent arrival variable snapshot for Flowchart jump restoration
    if (!options?.skipSnapshotWrite) {
      state.meta.branchSnapshots[node.id] = {
        variables: { ...state.run.variables },
        appliedOnceEffectKeys: [...state.run.appliedOnceEffectKeys]
      };
    }

    events.push({ type: "STAGE_CHANGED", stage: cloneStage(merged) });
    emitBgmSync(prevBgm, merged.bgm, events);
    events.push({ type: "BRANCH_ENTERED", nodeId: node.id });
    if (newlyVisited || !options?.skipSnapshotWrite) {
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
 * Supports both regular `scene`/`ending` nodes AND `branch.onRetryFromGameOver` cutscenes.
 */
export function getCurrentBeat(
  bundle: StoryBundle,
  state: EngineState
): Beat | null {
  if (state.run.phase !== "playing_scene") return null;
  if (state.run.activeSceneRefOverride) {
    const overrideScene = bundle.scenes[state.run.activeSceneRefOverride];
    return overrideScene?.beats[state.run.currentBeatIndex] ?? null;
  }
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
    case "START":
    case "RESET_RUN": {
      const prevBgm = state.run.stage.bgm;
      state.run = createInitialRun(bundle);
      emitBgmSync(prevBgm, null, events);
      enterNode(bundle, state, bundle.graph.startNodeId, events);
      return { state, events };
    }

    case "SET_VARIABLE_DEBUG": {
      const def = bundle.project.variables[command.variableId];
      const prevVal = state.run.variables[command.variableId] ?? def?.defaultValue ?? 0;
      const nextVal = clampIntVariable(command.value, def);
      state.run.variables[command.variableId] = nextVal;
      const delta = nextVal - prevVal;
      state.run.lastVariableDeltas = delta !== 0 ? { [command.variableId]: delta } : {};
      events.push({
        type: "VARIABLES_CHANGED",
        variables: { ...state.run.variables },
        deltas: { ...state.run.lastVariableDeltas }
      });
      return { state, events };
    }

    case "ADVANCE": {
      if (state.run.phase !== "playing_scene") {
        return { state, events };
      }

      // Case A: Playing a retry-only cutscene (`onRetryFromGameOver`) before landing on branch_choice
      if (state.run.activeSceneRefOverride && state.run.pendingRetryBranchId) {
        const retryScene = bundle.scenes[state.run.activeSceneRefOverride];
        if (!retryScene) {
          const branchId = state.run.pendingRetryBranchId;
          state.run.activeSceneRefOverride = null;
          state.run.pendingRetryBranchId = null;
          state.run.phase = "branch_choice";
          state.run.currentNodeId = branchId;
          events.push({ type: "BRANCH_ENTERED", nodeId: branchId });
          return { state, events };
        }

        const currentBeat = retryScene.beats[state.run.currentBeatIndex];
        if (
          currentBeat &&
          currentBeat.type === "cutscene" &&
          currentBeat.mode === "panel_sequence" &&
          state.run.currentSubStepIndex + 1 < currentBeat.panels.length
        ) {
          enterBeat(
            state,
            state.run.pendingRetryBranchId,
            state.run.currentBeatIndex,
            state.run.currentSubStepIndex + 1,
            currentBeat,
            events
          );
          return { state, events };
        }

        const nextBeatIndex = state.run.currentBeatIndex + 1;
        if (nextBeatIndex < retryScene.beats.length) {
          enterBeat(
            state,
            state.run.pendingRetryBranchId,
            nextBeatIndex,
            0,
            retryScene.beats[nextBeatIndex]!,
            events
          );
          return { state, events };
        }

        // Retry cutscene finished -> land directly on the branch choice WITHOUT re-running branch.effects
        const branchId = state.run.pendingRetryBranchId;
        state.run.activeSceneRefOverride = null;
        state.run.pendingRetryBranchId = null;
        state.run.currentNodeId = branchId;
        state.run.currentBeatIndex = 0;
        state.run.currentSubStepIndex = 0;
        state.run.phase = "branch_choice";
        events.push({ type: "BRANCH_ENTERED", nodeId: branchId });
        return { state, events };
      }

      // Case B: Regular scene or ending cutscene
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

      const evaluated = evaluateBranchChoices(node, state.run.variables);
      const visible = evaluated.visibleChoices.find(
        (v) => v.choice.id === command.choiceId
      );
      if (!visible) {
        events.push({
          type: "ERROR",
          code: "CHOICE_NOT_FOUND",
          message: `Choice '${command.choiceId}' is hidden or not found on branch '${node.id}'.`
        });
        return { state, events };
      }
      if (visible.locked) {
        events.push({
          type: "ERROR",
          code: "CHOICE_LOCKED",
          message: `Choice '${command.choiceId}' is locked by parameter conditions.`
        });
        return { state, events };
      }

      const choice = visible.choice;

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
        variablesSnapshot: { ...state.run.variables },
        appliedOnceEffectKeysSnapshot: [...state.run.appliedOnceEffectKeys]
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
      const dyingNodeId = state.run.activeEndingNodeId ?? state.run.currentNodeId;
      const dyingNode = findNode(bundle, dyingNodeId);
      const topFrame = state.run.branchStack.pop();
      if (!topFrame) {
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

      // Restore stage & parameter snapshot (NEVER re-apply branch.effects on rewind!)
      state.run.currentNodeId = branchNode.id;
      state.run.currentBeatIndex = 0;
      state.run.currentSubStepIndex = 0;
      state.run.activeEndingNodeId = null;
      state.run.activeEndingCode = null;
      state.run.activeSceneRefOverride = null;
      state.run.pendingRetryBranchId = null;
      state.run.stage = cloneStage(topFrame.stageSnapshot);
      state.run.variables = { ...topFrame.variablesSnapshot };
      state.run.appliedOnceEffectKeys = [...topFrame.appliedOnceEffectKeysSnapshot];
      state.run.lastVariableDeltas = {};

      events.push({
        type: "NODE_ENTERED",
        nodeId: branchNode.id,
        nodeType: "branch"
      });
      events.push({
        type: "STAGE_CHANGED",
        stage: cloneStage(state.run.stage)
      });
      events.push({
        type: "VARIABLES_CHANGED",
        variables: { ...state.run.variables },
        deltas: {}
      });
      emitBgmSync(prevBgm, state.run.stage.bgm, events);

      // Check retry-only cutscene priority:
      // 1. Dying game_over node's own onRetryFromGameOver (tracked per game_over.id for playMode="once")
      // 2. Fallback to target branch node's onRetryFromGameOver (tracked per branch.id for playMode="once")
      const gameOverRetry =
        dyingNode?.type === "ending" &&
        dyingNode.endingType === "game_over" &&
        dyingNode.onRetryFromGameOver
          ? {
              cfg: dyingNode.onRetryFromGameOver,
              source: "game_over" as const,
              sourceId: dyingNode.id
            }
          : null;
      const branchRetry = branchNode.onRetryFromGameOver
        ? {
            cfg: branchNode.onRetryFromGameOver,
            source: "branch" as const,
            sourceId: branchNode.id
          }
        : null;
      const activeRetry = gameOverRetry ?? branchRetry;

      if (activeRetry) {
        const playMode = activeRetry.cfg.playMode ?? "once";
        const playedList =
          activeRetry.source === "game_over"
            ? state.meta.playedRetryCutsceneGameOverIds
            : state.meta.playedRetryCutsceneBranchIds;
        const alreadyPlayed = playedList.includes(activeRetry.sourceId);
        const retryScene = bundle.scenes[activeRetry.cfg.sceneRef];
        if (
          retryScene &&
          retryScene.beats.length > 0 &&
          (playMode === "always" || !alreadyPlayed)
        ) {
          const marked = addUnique(playedList, activeRetry.sourceId);
          if (marked) {
            events.push({ type: "META_SAVE_REQUIRED", meta: { ...state.meta } });
          }
          state.run.phase = "playing_scene";
          state.run.activeSceneRefOverride = activeRetry.cfg.sceneRef;
          state.run.pendingRetryBranchId = branchNode.id;
          events.push({
            type: "RETRY_CUTSCENE_STARTED",
            branchNodeId: branchNode.id,
            sceneRef: activeRetry.cfg.sceneRef
          });
          enterBeat(state, branchNode.id, 0, 0, retryScene.beats[0]!, events);
          return { state, events };
        }
      }

      state.run.phase = "branch_choice";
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
        const isStoryEnding = target.type === "ending" && target.endingType === "ending";
        if (
          target.type !== "branch" &&
          !isStoryEnding &&
          target.id !== bundle.graph.startNodeId
        ) {
          events.push({
            type: "ERROR",
            code: "NODE_NOT_JUMPABLE",
            message: `Only visited branch nodes, story endings (replay) or the start node can be jumped to directly.`
          });
          return { state, events };
        }
      }

      const prevBgm = state.run.stage.bgm;
      const stackIdx = state.run.branchStack.findIndex(
        (f) => f.branchNodeId === target.id
      );

      let restoredStage: StageState;
      let restoredFromSnapshot = false;
      const savedBranchSnap = state.meta.branchSnapshots[target.id];

      if (target.type === "branch" && savedBranchSnap && !command.ignoreUnlockGate) {
        // Spec §4.2: Flowchart jump restores the most recent arrival variablesSnapshot from MetaSave
        restoredStage =
          stackIdx !== -1
            ? cloneStage(state.run.branchStack[stackIdx]!.stageSnapshot)
            : resolveStaticStageAtNode(bundle, target.id);
        state.run.variables = {
          ...createInitialVariables(bundle.project),
          ...savedBranchSnap.variables
        };
        state.run.appliedOnceEffectKeys = [...savedBranchSnap.appliedOnceEffectKeys];
        state.run.branchStack =
          stackIdx !== -1 ? state.run.branchStack.slice(0, stackIdx) : [];
        restoredFromSnapshot = true;
      } else if (stackIdx !== -1) {
        const frame = state.run.branchStack[stackIdx]!;
        restoredStage = cloneStage(frame.stageSnapshot);
        state.run.variables = { ...frame.variablesSnapshot };
        state.run.appliedOnceEffectKeys = [...frame.appliedOnceEffectKeysSnapshot];
        state.run.branchStack = state.run.branchStack.slice(0, stackIdx);
        restoredFromSnapshot = true;
      } else {
        restoredStage = resolveStaticStageAtNode(bundle, target.id);
        state.run.branchStack = [];
        state.run.variables = createInitialVariables(bundle.project);
        state.run.appliedOnceEffectKeys = [];
      }

      state.run.lastVariableDeltas = {};
      state.run.stage = restoredStage;
      emitBgmSync(prevBgm, restoredStage.bgm, events);
      if (target.type !== "branch") {
        events.push({
          type: "STAGE_CHANGED",
          stage: cloneStage(restoredStage)
        });
      }
      events.push({
        type: "VARIABLES_CHANGED",
        variables: { ...state.run.variables },
        deltas: {}
      });
      enterNode(bundle, state, target.id, events, 0, {
        skipEffects: restoredFromSnapshot,
        skipSnapshotWrite: restoredFromSnapshot
      });
      return { state, events };
    }
  }
}
