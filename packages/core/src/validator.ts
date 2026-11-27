import type { GraphNode, StoryBundle } from "./types.js";

export type ValidationSeverity = "error" | "warning";

export type ValidationCode =
  | "START_NODE_MISSING"
  | "DUPLICATE_NODE_ID"
  | "DUPLICATE_CHOICE_ID"
  | "DUPLICATE_ENDING_CODE"
  | "DEAD_END_NODE"
  | "BROKEN_NODE_REF"
  | "BROKEN_SCENE_REF"
  | "BROKEN_ASSET_REF"
  | "SCENE_ONLY_CYCLE"
  | "UNREACHABLE_NODE"
  | "UNBRANCHED_GAME_OVER"
  | "EMPTY_SCENE"
  | "EMPTY_PANEL_SEQUENCE";

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: ValidationCode;
  message: string;
  nodeId?: string;
  sceneRef?: string;
  beatIndex?: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  issues: ValidationIssue[];
}

/**
 * 8-Rule Static Graph & Asset Validator:
 * 1. Missing startNodeId reference
 * 2. Dead-end nodes (scene without nextNodeId, branch with 0 choices)
 * 3. Broken references (targetNodeId, sceneRef, background/character/expression/cutscene/audio asset IDs)
 * 4. Unreachable (orphan) nodes
 * 5. Unbranched game_over (game_over reachable without passing any branch node)
 * 6. Scene-only cycles (guaranteed runtime infinite loop)
 * 7. Duplicate node IDs, duplicate choice IDs within a branch, duplicate endingCode
 * 8. Empty scenes / empty panel_sequence beats
 */
export function validateBundle(bundle: StoryBundle): ValidationResult {
  const issues: ValidationIssue[] = [];
  const { project, graph, scenes } = bundle;
  const assets = project.assets;

  const nodeMap = new Map<string, GraphNode>();
  const endingCodes = new Map<string, string>();

  // Rule 7: Duplicate node IDs & ending codes
  for (const node of graph.nodes) {
    if (nodeMap.has(node.id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_NODE_ID",
        nodeId: node.id,
        message: `Duplicate node id '${node.id}'.`
      });
    } else {
      nodeMap.set(node.id, node);
    }

    if (node.type === "ending") {
      const existingNodeId = endingCodes.get(node.endingCode);
      if (existingNodeId) {
        issues.push({
          severity: "error",
          code: "DUPLICATE_ENDING_CODE",
          nodeId: node.id,
          message: `Duplicate endingCode '${node.endingCode}' (also used by '${existingNodeId}').`
        });
      } else {
        endingCodes.set(node.endingCode, node.id);
      }
    }
  }

  // Rule 1: startNodeId check
  if (!graph.startNodeId || !nodeMap.has(graph.startNodeId)) {
    issues.push({
      severity: "error",
      code: "START_NODE_MISSING",
      message: `startNodeId '${graph.startNodeId}' does not exist in graph.nodes.`
    });
  }

  const checkBg = (bg: string | null | undefined, ctx: Partial<ValidationIssue>) => {
    if (bg && !(bg in assets.backgrounds)) {
      issues.push({
        severity: "error",
        code: "BROKEN_ASSET_REF",
        ...ctx,
        message: `Unknown background asset '${bg}'.`
      });
    }
  };

  const checkAudio = (
    audioId: string | null | undefined,
    ctx: Partial<ValidationIssue>
  ) => {
    if (audioId && !(audioId in assets.audio)) {
      issues.push({
        severity: "error",
        code: "BROKEN_ASSET_REF",
        ...ctx,
        message: `Unknown audio asset '${audioId}'.`
      });
    }
  };

  const checkCutscene = (cgId: string, ctx: Partial<ValidationIssue>) => {
    if (!(cgId in assets.cutscenes)) {
      issues.push({
        severity: "error",
        code: "BROKEN_ASSET_REF",
        ...ctx,
        message: `Unknown cutscene asset '${cgId}'.`
      });
    }
  };

  const checkCharacters = (
    chars: { id: string; expression: string }[] | undefined,
    ctx: Partial<ValidationIssue>
  ) => {
    if (!chars) return;
    for (const c of chars) {
      const charDef = assets.characters[c.id];
      if (!charDef) {
        issues.push({
          severity: "error",
          code: "BROKEN_ASSET_REF",
          ...ctx,
          message: `Unknown character '${c.id}'.`
        });
      } else if (!(c.expression in charDef.expressions)) {
        issues.push({
          severity: "error",
          code: "BROKEN_ASSET_REF",
          ...ctx,
          message: `Unknown expression '${c.expression}' for character '${c.id}'.`
        });
      }
    }
  };

  const validateSceneRef = (sceneRef: string, nodeId: string) => {
    const scene = scenes[sceneRef];
    if (!scene) {
      issues.push({
        severity: "error",
        code: "BROKEN_SCENE_REF",
        nodeId,
        sceneRef,
        message: `Scene file '${sceneRef}' referenced by '${nodeId}' was not found.`
      });
      return;
    }

    if (scene.beats.length === 0) {
      issues.push({
        severity: "warning",
        code: "EMPTY_SCENE",
        nodeId,
        sceneRef,
        message: `Scene '${sceneRef}' has 0 beats.`
      });
      return;
    }

    scene.beats.forEach((beat, beatIndex) => {
      const ctx = { nodeId, sceneRef, beatIndex };
      if (beat.type === "vn") {
        checkBg(beat.bg, ctx);
        checkAudio(beat.bgm, ctx);
        checkAudio(beat.sfx, ctx);
        checkCharacters(beat.characters, ctx);
        if (beat.speakerCharacterId && !(beat.speakerCharacterId in assets.characters)) {
          issues.push({
            severity: "error",
            code: "BROKEN_ASSET_REF",
            ...ctx,
            message: `Unknown speakerCharacterId '${beat.speakerCharacterId}'.`
          });
        }
      } else if (beat.type === "cutscene") {
        checkAudio(beat.sfx, ctx);
        if (beat.mode === "fullscreen_cg") {
          checkCutscene(beat.image, ctx);
        } else {
          if (beat.panels.length === 0) {
            issues.push({
              severity: "error",
              code: "EMPTY_PANEL_SEQUENCE",
              ...ctx,
              message: `panel_sequence beat #${beatIndex} in '${sceneRef}' has 0 panels.`
            });
          }
          for (const panel of beat.panels) {
            checkCutscene(panel.image, ctx);
          }
        }
      } else if (beat.type === "audio") {
        checkAudio(beat.bgm, ctx);
        checkAudio(beat.sfx, ctx);
      }
    });
  };

  // Rules 2, 3, 7, 8: Per-node validation
  for (const node of graph.nodes) {
    if (node.type === "scene") {
      if (!node.nextNodeId) {
        issues.push({
          severity: "error",
          code: "DEAD_END_NODE",
          nodeId: node.id,
          message: `Scene node '${node.id}' has no nextNodeId.`
        });
      } else if (!nodeMap.has(node.nextNodeId)) {
        issues.push({
          severity: "error",
          code: "BROKEN_NODE_REF",
          nodeId: node.id,
          message: `Scene node '${node.id}' points to missing nextNodeId '${node.nextNodeId}'.`
        });
      }
      validateSceneRef(node.sceneRef, node.id);
    } else if (node.type === "branch") {
      if (node.choices.length === 0) {
        issues.push({
          severity: "error",
          code: "DEAD_END_NODE",
          nodeId: node.id,
          message: `Branch node '${node.id}' has 0 choices.`
        });
      }
      const seenChoiceIds = new Set<string>();
      for (const choice of node.choices) {
        if (seenChoiceIds.has(choice.id)) {
          issues.push({
            severity: "error",
            code: "DUPLICATE_CHOICE_ID",
            nodeId: node.id,
            message: `Branch '${node.id}' has duplicate choice id '${choice.id}'.`
          });
        } else {
          seenChoiceIds.add(choice.id);
        }
        if (!nodeMap.has(choice.targetNodeId)) {
          issues.push({
            severity: "error",
            code: "BROKEN_NODE_REF",
            nodeId: node.id,
            message: `Choice '${choice.id}' on '${node.id}' points to missing node '${choice.targetNodeId}'.`
          });
        }
      }
      if (node.stageSnapshot) {
        checkBg(node.stageSnapshot.bg, { nodeId: node.id });
        checkAudio(node.stageSnapshot.bgm, { nodeId: node.id });
        checkCharacters(node.stageSnapshot.characters, { nodeId: node.id });
      }
    } else if (node.type === "ending") {
      validateSceneRef(node.sceneRef, node.id);
    }
  }

  // Rule 4: Reachability from startNodeId
  const reachable = new Set<string>();
  if (nodeMap.has(graph.startNodeId)) {
    const queue = [graph.startNodeId];
    reachable.add(graph.startNodeId);
    while (queue.length > 0) {
      const id = queue.shift()!;
      const node = nodeMap.get(id);
      if (!node) continue;
      const nextIds =
        node.type === "scene"
          ? [node.nextNodeId]
          : node.type === "branch"
          ? node.choices.map((c) => c.targetNodeId)
          : [];
      for (const nextId of nextIds) {
        if (nodeMap.has(nextId) && !reachable.has(nextId)) {
          reachable.add(nextId);
          queue.push(nextId);
        }
      }
    }

    for (const node of graph.nodes) {
      if (!reachable.has(node.id)) {
        issues.push({
          severity: "warning",
          code: "UNREACHABLE_NODE",
          nodeId: node.id,
          message: `Node '${node.id}' is unreachable from startNodeId '${graph.startNodeId}'.`
        });
      }
    }
  }

  // Rule 5: Unbranched game_over detection (BFS stopping at branch nodes)
  if (nodeMap.has(graph.startNodeId)) {
    const visitedNoBranch = new Set<string>();
    const queue = [graph.startNodeId];
    visitedNoBranch.add(graph.startNodeId);
    while (queue.length > 0) {
      const id = queue.shift()!;
      const node = nodeMap.get(id);
      if (!node) continue;
      if (node.type === "branch") {
        // Crossing a branch satisfies the requirement
        continue;
      }
      if (node.type === "ending" && node.endingType === "game_over") {
        issues.push({
          severity: "warning",
          code: "UNBRANCHED_GAME_OVER",
          nodeId: node.id,
          message: `Game over node '${node.id}' can be reached without passing any branch node (runtime will fall back to startNodeId).`
        });
        continue;
      }
      if (node.type === "scene" && nodeMap.has(node.nextNodeId)) {
        if (!visitedNoBranch.has(node.nextNodeId)) {
          visitedNoBranch.add(node.nextNodeId);
          queue.push(node.nextNodeId);
        }
      }
    }
  }

  // Rule 6: Scene-only cycle detection (guaranteed infinite loop)
  const sceneColor = new Map<string, "visiting" | "done">();
  for (const node of graph.nodes) {
    if (node.type !== "scene" || sceneColor.has(node.id)) continue;
    let cur: GraphNode | undefined = node;
    const trail: string[] = [];
    while (cur && cur.type === "scene") {
      const status = sceneColor.get(cur.id);
      if (status === "visiting") {
        issues.push({
          severity: "error",
          code: "SCENE_ONLY_CYCLE",
          nodeId: cur.id,
          message: `Scene-only cycle detected involving '${cur.id}' (infinite loop with no branch or ending).`
        });
        break;
      }
      if (status === "done") break;
      sceneColor.set(cur.id, "visiting");
      trail.push(cur.id);
      cur = nodeMap.get(cur.nextNodeId);
    }
    for (const id of trail) {
      sceneColor.set(id, "done");
    }
  }

  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warning");

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    issues
  };
}
