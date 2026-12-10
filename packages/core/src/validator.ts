import {
  MAX_CHARACTERS_PER_SLOT,
  type CharacterPlacement,
  type GraphNode,
  type ParameterCondition,
  type ParameterEffect,
  type StoryBundle
} from "./types.js";

export type ValidationSeverity = "error" | "warning";

export type ValidationCode =
  | "START_NODE_MISSING"
  | "DUPLICATE_NODE_ID"
  | "DUPLICATE_CHOICE_ID"
  | "DUPLICATE_RULE_ID"
  | "DUPLICATE_ENDING_CODE"
  | "DEAD_END_NODE"
  | "BROKEN_NODE_REF"
  | "BROKEN_SCENE_REF"
  | "BROKEN_ASSET_REF"
  | "BROKEN_VARIABLE_REF"
  | "SCENE_ONLY_CYCLE"
  | "UNREACHABLE_NODE"
  | "UNBRANCHED_GAME_OVER"
  | "ALL_CHOICES_CONDITIONAL"
  | "EMPTY_SCENE"
  | "EMPTY_PANEL_SEQUENCE"
  | "SLOT_OVERCROWDED";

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
 * Static Graph, Asset & Parameter Validator (v0.2):
 * 1. Missing startNodeId reference
 * 2. Dead-end nodes (scene without nextNodeId, branch with 0 choices, condition without defaultTargetNodeId)
 * 3. Broken references (targetNodeId, sceneRef, onRetryFromGameOver.sceneRef, asset IDs, variable IDs)
 * 4. Unreachable (orphan) nodes
 * 5. Unbranched game_over (game_over reachable without passing any branch node)
 * 6. Auto-only cycles (cycle containing only scene/condition nodes with no branch/ending -> infinite loop Error)
 * 7. Duplicate node IDs, choice IDs, rule IDs, endingCodes
 * 8. Empty scenes / empty panel_sequence / branches with 0 unconditional choices (soft-lock warning)
 */
export function validateBundle(bundle: StoryBundle): ValidationResult {
  const issues: ValidationIssue[] = [];
  const { project, graph, scenes } = bundle;
  const assets = project.assets;
  const variables = project.variables;

  const nodeMap = new Map<string, GraphNode>();
  const endingCodes = new Map<string, string>();

  // Duplicate node IDs & ending codes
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

  // startNodeId check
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
    chars: CharacterPlacement[] | undefined,
    ctx: Partial<ValidationIssue>
  ) => {
    if (!chars) return;
    for (const slot of ["left", "center", "right"] as const) {
      const count = chars.filter((c) => c.slot === slot).length;
      if (count > MAX_CHARACTERS_PER_SLOT) {
        issues.push({
          severity: "warning",
          code: "SLOT_OVERCROWDED",
          ...ctx,
          message: `${count} characters share the '${slot}' slot (max ${MAX_CHARACTERS_PER_SLOT}).`
        });
      }
    }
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

  const checkEffects = (effects: ParameterEffect[] | undefined, nodeId: string) => {
    if (!effects) return;
    for (const eff of effects) {
      if (!(eff.variableId in variables)) {
        issues.push({
          severity: "error",
          code: "BROKEN_VARIABLE_REF",
          nodeId,
          message: `Unknown variable '${eff.variableId}' in effects on '${nodeId}'.`
        });
      }
    }
  };

  const checkConditions = (conds: ParameterCondition[] | undefined, nodeId: string) => {
    if (!conds) return;
    for (const cond of conds) {
      if (!(cond.variableId in variables)) {
        issues.push({
          severity: "error",
          code: "BROKEN_VARIABLE_REF",
          nodeId,
          message: `Unknown variable '${cond.variableId}' in condition on '${nodeId}'.`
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

  // Per-node validation
  for (const node of graph.nodes) {
    checkEffects(node.effects, node.id);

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
      } else {
        const hasUnconditional = node.choices.some(
          (c) => !c.conditions || c.conditions.length === 0
        );
        if (!hasUnconditional) {
          issues.push({
            severity: "warning",
            code: "ALL_CHOICES_CONDITIONAL",
            nodeId: node.id,
            message: `Branch '${node.id}' has no unconditional choice (risk of empty/locked choices).`
          });
        }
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
        checkConditions(choice.conditions, node.id);
      }

      if (node.stageSnapshot) {
        checkBg(node.stageSnapshot.bg, { nodeId: node.id });
        checkAudio(node.stageSnapshot.bgm, { nodeId: node.id });
        checkCharacters(node.stageSnapshot.characters, { nodeId: node.id });
      }
      if (node.onRetryFromGameOver) {
        validateSceneRef(node.onRetryFromGameOver.sceneRef, node.id);
      }
    } else if (node.type === "condition") {
      if (!node.defaultTargetNodeId) {
        issues.push({
          severity: "error",
          code: "DEAD_END_NODE",
          nodeId: node.id,
          message: `Condition node '${node.id}' requires a defaultTargetNodeId (Else).`
        });
      } else if (!nodeMap.has(node.defaultTargetNodeId)) {
        issues.push({
          severity: "error",
          code: "BROKEN_NODE_REF",
          nodeId: node.id,
          message: `Condition node '${node.id}' defaultTargetNodeId '${node.defaultTargetNodeId}' does not exist.`
        });
      }

      const seenRuleIds = new Set<string>();
      for (const rule of node.rules) {
        if (seenRuleIds.has(rule.id)) {
          issues.push({
            severity: "error",
            code: "DUPLICATE_RULE_ID",
            nodeId: node.id,
            message: `Condition '${node.id}' has duplicate rule id '${rule.id}'.`
          });
        } else {
          seenRuleIds.add(rule.id);
        }
        if (!nodeMap.has(rule.targetNodeId)) {
          issues.push({
            severity: "error",
            code: "BROKEN_NODE_REF",
            nodeId: node.id,
            message: `Condition rule '${rule.id}' on '${node.id}' points to missing node '${rule.targetNodeId}'.`
          });
        }
        checkConditions(rule.conditions, node.id);
      }
    } else if (node.type === "ending") {
      validateSceneRef(node.sceneRef, node.id);
      if (node.onRetryFromGameOver) {
        validateSceneRef(node.onRetryFromGameOver.sceneRef, node.id);
      }
    }
  }

  // Reachability from startNodeId
  const getNextIds = (node: GraphNode): string[] => {
    if (node.type === "scene") return [node.nextNodeId];
    if (node.type === "branch") return node.choices.map((c) => c.targetNodeId);
    if (node.type === "condition") {
      return [...node.rules.map((r) => r.targetNodeId), node.defaultTargetNodeId];
    }
    return [];
  };

  if (nodeMap.has(graph.startNodeId)) {
    const reachable = new Set<string>([graph.startNodeId]);
    const queue = [graph.startNodeId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const node = nodeMap.get(id);
      if (!node) continue;
      for (const nextId of getNextIds(node)) {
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

  // Unbranched game_over detection (BFS stopping at branch nodes)
  if (nodeMap.has(graph.startNodeId)) {
    const visitedNoBranch = new Set<string>([graph.startNodeId]);
    const queue = [graph.startNodeId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      const node = nodeMap.get(id);
      if (!node || node.type === "branch") continue;
      if (node.type === "ending" && node.endingType === "game_over") {
        issues.push({
          severity: "warning",
          code: "UNBRANCHED_GAME_OVER",
          nodeId: node.id,
          message: `Game over node '${node.id}' can be reached without passing any branch node (runtime will fall back to startNodeId).`
        });
        continue;
      }
      for (const nextId of getNextIds(node)) {
        if (nodeMap.has(nextId) && !visitedNoBranch.has(nextId)) {
          visitedNoBranch.add(nextId);
          queue.push(nextId);
        }
      }
    }
  }

  // Auto-only cycle detection (cycles consisting strictly of scene/condition nodes with no branch/ending)
  const autoColor = new Map<string, "visiting" | "done">();
  const reportedCycleNodes = new Set<string>();

  const dfsAuto = (nodeId: string) => {
    const node = nodeMap.get(nodeId);
    if (!node || (node.type !== "scene" && node.type !== "condition")) return;
    autoColor.set(nodeId, "visiting");

    for (const nextId of getNextIds(node)) {
      const nextNode = nodeMap.get(nextId);
      if (!nextNode || (nextNode.type !== "scene" && nextNode.type !== "condition")) {
        continue;
      }
      const c = autoColor.get(nextId);
      if (c === "visiting") {
        if (!reportedCycleNodes.has(nextId)) {
          reportedCycleNodes.add(nextId);
          issues.push({
            severity: "error",
            code: "SCENE_ONLY_CYCLE",
            nodeId: nextId,
            message: `Auto-only cycle detected involving '${nextId}' (infinite loop across scene/condition nodes with no branch or ending).`
          });
        }
      } else if (!c) {
        dfsAuto(nextId);
      }
    }

    autoColor.set(nodeId, "done");
  };

  for (const node of graph.nodes) {
    if (
      (node.type === "scene" || node.type === "condition") &&
      !autoColor.has(node.id)
    ) {
      dfsAuto(node.id);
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
