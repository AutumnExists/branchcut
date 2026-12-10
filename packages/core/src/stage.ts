import {
  CHARACTER_GROUP_LAYOUT,
  MAX_CHARACTERS_PER_SLOT,
  type Beat,
  type CharacterPlacement,
  type GraphNode,
  type StageSnapshot,
  type StageState,
  type StoryBundle
} from "./types.js";

export interface StageCharacterLayout {
  /** Shift from the slot anchor, in % of stage width (+ = right). */
  offsetX: number;
  scale: number;
  zIndex: number;
  /** false while someone else is speaking: render dimmed. */
  active: boolean;
}

/**
 * Places characters that share a slot one behind another, and lights the speaker.
 * `speaker` is the speaking character id, or any other speaker name (an off-stage voice dims
 * everyone); null (narration) keeps everyone lit. Returns one layout per input character, in order.
 */
export function layoutStageCharacters(
  characters: CharacterPlacement[],
  speaker: string | null
): StageCharacterLayout[] {
  const { stepX, depthScale } = CHARACTER_GROUP_LAYOUT;
  return characters.map((ch, i) => {
    const group = characters.filter((c) => c.slot === ch.slot);
    const index = characters.slice(0, i).filter((c) => c.slot === ch.slot).length;
    const depth = group.length - 1 - index; // layers standing in front of this one
    const offsetX =
      ch.slot === "left"
        ? 0 - depth * stepX // not -depth*stepX: avoids -0
        : ch.slot === "right"
        ? depth * stepX
        : (index - (group.length - 1) / 2) * stepX;
    const speaking = speaker !== null && ch.id === speaker;
    return {
      offsetX,
      scale: depthScale ** depth,
      zIndex: index + (speaking ? MAX_CHARACTERS_PER_SLOT : 0),
      active: speaker === null || speaking
    };
  });
}

export function createEmptyStage(): StageState {
  return {
    bg: null,
    bgm: null,
    characters: []
  };
}

export function cloneStage(stage: StageState): StageState {
  return {
    bg: stage.bg,
    bgm: stage.bgm,
    characters: stage.characters.map((c) => ({ ...c }))
  };
}

/**
 * Merges an optional explicit StageSnapshot onto a live StageState.
 * Omitted (undefined) fields automatically inherit from base;
 * null explicitly clears bg or bgm; characters replaces the character list when provided.
 */
export function mergeStageSnapshot(
  base: StageState,
  override?: StageSnapshot
): StageState {
  const next = cloneStage(base);
  if (!override) return next;
  if (override.bg !== undefined) {
    next.bg = override.bg;
  }
  if (override.bgm !== undefined) {
    next.bgm = override.bgm;
  }
  if (override.characters !== undefined) {
    next.characters = override.characters.map((c) => ({ ...c }));
  }
  return next;
}

export interface StageBeatReduction {
  stage: StageState;
  stageChanged: boolean;
  bgmAction?:
    | { type: "play"; assetId: string; fadeMs?: number }
    | { type: "stop"; fadeMs?: number };
  sfx?: string;
}

/**
 * Pure deterministic reducer for applying a beat onto the current StageState.
 * Only fields specified in the beat mutate the stage; omitted fields persist.
 */
export function reduceStageWithBeat(
  current: StageState,
  beat: Beat
): StageBeatReduction {
  const next = cloneStage(current);
  let stageChanged = false;
  let bgmAction: StageBeatReduction["bgmAction"];
  let sfx: string | undefined;

  if (beat.type === "vn") {
    if (beat.bg !== undefined && beat.bg !== next.bg) {
      next.bg = beat.bg;
      stageChanged = true;
    }
    if (beat.clearCharacters) {
      if (next.characters.length > 0) {
        next.characters = [];
        stageChanged = true;
      }
    } else if (beat.characters !== undefined) {
      next.characters = beat.characters.map((c) => ({ ...c }));
      stageChanged = true;
    }
    if (beat.bgm !== undefined && beat.bgm !== next.bgm) {
      next.bgm = beat.bgm;
      stageChanged = true;
      bgmAction =
        beat.bgm === null
          ? { type: "stop" }
          : { type: "play", assetId: beat.bgm };
    }
    if (beat.sfx) {
      sfx = beat.sfx;
    }
  } else if (beat.type === "cutscene") {
    if (beat.sfx) {
      sfx = beat.sfx;
    }
  } else if (beat.type === "audio") {
    if (beat.bgm !== undefined && beat.bgm !== next.bgm) {
      next.bgm = beat.bgm;
      stageChanged = true;
      bgmAction =
        beat.bgm === null
          ? { type: "stop", fadeMs: beat.fadeMs }
          : { type: "play", assetId: beat.bgm, fadeMs: beat.fadeMs };
    } else if (beat.bgm === null && next.bgm === null) {
      // Idempotent stop; no change needed.
    } else if (beat.bgm && beat.bgm === next.bgm) {
      // Already playing same BGM; no restart needed.
    }
    if (beat.sfx) {
      sfx = beat.sfx;
    }
  }

  return { stage: next, stageChanged, bgmAction, sfx };
}

function getOutgoingNodeIds(node: GraphNode): string[] {
  if (node.type === "scene") return [node.nextNodeId];
  if (node.type === "branch") return node.choices.map((c) => c.targetNodeId);
  if (node.type === "condition") {
    return [...node.rules.map((r) => r.targetNodeId), node.defaultTargetNodeId];
  }
  return [];
}

/**
 * Reconstructs the deterministic StageState at `targetNodeId` by finding the
 * canonical shortest path from `graph.startNodeId` to `targetNodeId` and
 * replaying all preceding scene beats and branch snapshots.
 *
 * Used when jumping directly from the Flowchart UI or Editor "Play from here"
 * so authors don't have to manually duplicate stageSnapshot on every branch.
 */
export function resolveStaticStageAtNode(
  bundle: StoryBundle,
  targetNodeId: string
): StageState {
  const nodeMap = new Map<string, GraphNode>();
  for (const node of bundle.graph.nodes) {
    nodeMap.set(node.id, node);
  }

  const target = nodeMap.get(targetNodeId);
  if (!target) {
    return createEmptyStage();
  }

  // BFS from startNodeId to targetNodeId
  const startId = bundle.graph.startNodeId;
  const parentMap = new Map<string, string | null>();
  const queue: string[] = [];

  if (nodeMap.has(startId)) {
    parentMap.set(startId, null);
    queue.push(startId);
  }

  let found = false;
  while (queue.length > 0) {
    const curId = queue.shift()!;
    if (curId === targetNodeId) {
      found = true;
      break;
    }
    const curNode = nodeMap.get(curId);
    if (!curNode) continue;
    for (const nextId of getOutgoingNodeIds(curNode)) {
      if (!parentMap.has(nextId) && nodeMap.has(nextId)) {
        parentMap.set(nextId, curId);
        queue.push(nextId);
      }
    }
  }

  if (!found) {
    // Unreachable node (e.g. during authoring): apply its own snapshot if branch.
    return target.type === "branch"
      ? mergeStageSnapshot(createEmptyStage(), target.stageSnapshot)
      : createEmptyStage();
  }

  // Reconstruct path [startId, ..., targetNodeId]
  const path: string[] = [];
  let cursor: string | null = targetNodeId;
  while (cursor !== null) {
    path.push(cursor);
    cursor = parentMap.get(cursor) ?? null;
  }
  path.reverse();

  let stage = createEmptyStage();
  for (let i = 0; i < path.length; i++) {
    const id = path[i]!;
    const node = nodeMap.get(id);
    if (!node) continue;
    const isTarget = i === path.length - 1;

    if (node.type === "branch") {
      stage = mergeStageSnapshot(stage, node.stageSnapshot);
    } else if (node.type === "scene" && !isTarget) {
      // Replay preceding scene's beats to reach the entry state of the next node
      const scene = bundle.scenes[node.sceneRef];
      if (scene) {
        for (const beat of scene.beats) {
          stage = reduceStageWithBeat(stage, beat).stage;
        }
      }
    }
  }

  return stage;
}
