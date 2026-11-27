import { sanitizeAssetSlug } from "./assets.js";
import type {
  BranchChoice,
  BranchNode,
  ConditionNode,
  ParameterCondition,
  ParameterEffect,
  ProjectConfig,
  StoryBundle,
  StoryGraph,
  VariableDefinition
} from "./types.js";

/**
 * Truncates toward zero (`Math.trunc` — 100% parity with Godot 4 `int()`)
 * and clamps to optional `min` / `max` bounds.
 */
export function clampIntVariable(
  value: number,
  def?: VariableDefinition
): number {
  let n = Math.trunc(value);
  if (!Number.isFinite(n)) n = 0;
  // Normalize -0 to 0 for clean deterministic JSON/equality checks
  if (Object.is(n, -0)) n = 0;
  if (def?.min !== undefined && n < def.min) n = def.min;
  if (def?.max !== undefined && n > def.max) n = def.max;
  return n;
}

export function createInitialVariables(
  project: ProjectConfig
): Record<string, number> {
  const vars: Record<string, number> = {};
  for (const [id, def] of Object.entries(project.variables)) {
    vars[id] = clampIntVariable(def.defaultValue ?? 0, def);
  }
  return vars;
}

export function applyParameterEffectValue(
  current: number,
  effect: ParameterEffect,
  def?: VariableDefinition
): number {
  let raw: number;
  switch (effect.op) {
    case "add":
      raw = current + Math.trunc(effect.value);
      break;
    case "sub":
      raw = current - Math.trunc(effect.value);
      break;
    case "mul":
      // Always truncate toward zero (Math.trunc), matching Godot 4 GDScript int()
      raw = Math.trunc(current * effect.value);
      break;
    case "set":
      raw = Math.trunc(effect.value);
      break;
  }
  return clampIntVariable(raw, def);
}

export interface NodeEffectsResult {
  variables: Record<string, number>;
  deltas: Record<string, number>;
  appliedOnceEffectKeys: string[];
  changed: boolean;
}

export function applyNodeEffects(
  project: ProjectConfig,
  currentVars: Record<string, number>,
  appliedOnceKeys: string[],
  nodeId: string,
  effects?: ParameterEffect[]
): NodeEffectsResult {
  if (!effects || effects.length === 0) {
    return {
      variables: { ...currentVars },
      deltas: {},
      appliedOnceEffectKeys: [...appliedOnceKeys],
      changed: false
    };
  }

  const nextVars: Record<string, number> = { ...currentVars };
  const deltas: Record<string, number> = {};
  const nextOnceKeys = [...appliedOnceKeys];
  let changed = false;

  effects.forEach((effect, idx) => {
    const policy = effect.applyPolicy ?? "always";
    const key = `${nodeId}:${idx}`;
    if (policy === "once_per_run" && nextOnceKeys.includes(key)) {
      return;
    }

    const def = project.variables[effect.variableId];
    const prevVal = nextVars[effect.variableId] ?? def?.defaultValue ?? 0;
    const nextVal = applyParameterEffectValue(prevVal, effect, def);
    nextVars[effect.variableId] = nextVal;

    const delta = nextVal - prevVal;
    if (delta !== 0) {
      deltas[effect.variableId] = (deltas[effect.variableId] ?? 0) + delta;
      changed = true;
    }

    if (policy === "once_per_run") {
      nextOnceKeys.push(key);
    }
  });

  return {
    variables: nextVars,
    deltas,
    appliedOnceEffectKeys: nextOnceKeys,
    changed
  };
}

export function evaluateCondition(
  variables: Record<string, number>,
  condition: ParameterCondition
): boolean {
  const lhs = Math.trunc(variables[condition.variableId] ?? 0);
  const rhs = Math.trunc(condition.value);
  switch (condition.op) {
    case ">=":
      return lhs >= rhs;
    case ">":
      return lhs > rhs;
    case "<=":
      return lhs <= rhs;
    case "<":
      return lhs < rhs;
    case "==":
      return lhs === rhs;
    case "!=":
      return lhs !== rhs;
  }
}

export function evaluateConditions(
  variables: Record<string, number>,
  conditions?: ParameterCondition[]
): boolean {
  if (!conditions || conditions.length === 0) return true;
  return conditions.every((c) => evaluateCondition(variables, c));
}

export interface EvaluatedBranchChoice {
  choice: BranchChoice;
  locked: boolean;
  lockedHint?: string;
}

export interface EvaluatedBranchChoicesResult {
  visibleChoices: EvaluatedBranchChoice[];
  usedSoftLockFallback: boolean;
}

/**
 * Evaluates all choices on a branch node against current integer variables.
 * Soft-lock guard: if 0 unlocked choices remain (all hidden or all locked),
 * exposes & unlocks the first choice so the player can never get stuck.
 */
export function evaluateBranchChoices(
  node: BranchNode,
  variables: Record<string, number>
): EvaluatedBranchChoicesResult {
  const visibleChoices: EvaluatedBranchChoice[] = [];

  for (const choice of node.choices) {
    const passed = evaluateConditions(variables, choice.conditions);
    if (passed) {
      visibleChoices.push({ choice, locked: false });
    } else if (choice.whenLocked === "show_locked") {
      visibleChoices.push({
        choice,
        locked: true,
        lockedHint: choice.lockedHint
      });
    }
  }

  const hasUnlocked = visibleChoices.some((item) => !item.locked);
  if (!hasUnlocked && node.choices.length > 0) {
    const first = node.choices[0]!;
    const existingIdx = visibleChoices.findIndex((v) => v.choice.id === first.id);
    if (existingIdx !== -1) {
      visibleChoices[existingIdx] = { choice: first, locked: false };
    } else {
      visibleChoices.unshift({ choice: first, locked: false });
    }
    return { visibleChoices, usedSoftLockFallback: true };
  }

  return { visibleChoices, usedSoftLockFallback: false };
}

/**
 * Evaluates a `condition` node's rules top-to-bottom (`if / else if`) and falls back
 * to the mandatory `defaultTargetNodeId` (`else`).
 */
export function evaluateConditionNode(
  node: ConditionNode,
  variables: Record<string, number>
): { matchedRuleId: string | null; targetNodeId: string } {
  for (const rule of node.rules) {
    if (evaluateConditions(variables, rule.conditions)) {
      return { matchedRuleId: rule.id, targetNodeId: rule.targetNodeId };
    }
  }
  return { matchedRuleId: null, targetNodeId: node.defaultTargetNodeId };
}

// ---------- Non-tree Graph Back-Edge Detection (for Loop Visualization) ----------

/**
 * Identifies back-edges (loop edges pointing to an ancestor in the DFS tree from startNodeId).
 * Returns edge IDs formatted identically to editor RF edge IDs:
 * - scene: `${source}->${target}`
 * - branch: `${source}:${choice.id}->${target}`
 * - condition rule: `${source}:${rule.id}->${target}`
 * - condition default: `${source}:default->${target}`
 */
export function detectBackEdgeIds(graph: StoryGraph): Set<string> {
  const backEdges = new Set<string>();
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const color = new Map<string, "visiting" | "done">();

  const visit = (nodeId: string) => {
    const node = nodeMap.get(nodeId);
    if (!node) return;
    color.set(nodeId, "visiting");

    const outgoing: Array<{ edgeId: string; target: string }> = [];
    if (node.type === "scene") {
      outgoing.push({ edgeId: `${node.id}->${node.nextNodeId}`, target: node.nextNodeId });
    } else if (node.type === "branch") {
      for (const c of node.choices) {
        outgoing.push({
          edgeId: `${node.id}:${c.id}->${c.targetNodeId}`,
          target: c.targetNodeId
        });
      }
    } else if (node.type === "condition") {
      for (const r of node.rules) {
        outgoing.push({
          edgeId: `${node.id}:${r.id}->${r.targetNodeId}`,
          target: r.targetNodeId
        });
      }
      outgoing.push({
        edgeId: `${node.id}:default->${node.defaultTargetNodeId}`,
        target: node.defaultTargetNodeId
      });
    }

    for (const { edgeId, target } of outgoing) {
      if (!nodeMap.has(target)) continue;
      const targetColor = color.get(target);
      if (targetColor === "visiting") {
        backEdges.add(edgeId);
      } else if (!targetColor) {
        visit(target);
      }
    }

    color.set(nodeId, "done");
  };

  if (nodeMap.has(graph.startNodeId)) {
    visit(graph.startNodeId);
  }
  for (const node of graph.nodes) {
    if (!color.has(node.id)) {
      visit(node.id);
    }
  }

  return backEdges;
}

// ---------- Variable Referential Integrity ----------

export interface VariableUsage {
  nodeId: string;
  nodeTitle: string;
  location: "effect" | "choice_condition" | "condition_rule";
}

export function findVariableUsages(
  bundle: StoryBundle,
  variableId: string
): VariableUsage[] {
  const usages: VariableUsage[] = [];
  for (const node of bundle.graph.nodes) {
    if (node.effects?.some((e) => e.variableId === variableId)) {
      usages.push({ nodeId: node.id, nodeTitle: node.title, location: "effect" });
    }
    if (node.type === "branch") {
      if (
        node.choices.some((c) =>
          c.conditions?.some((cond) => cond.variableId === variableId)
        )
      ) {
        usages.push({
          nodeId: node.id,
          nodeTitle: node.title,
          location: "choice_condition"
        });
      }
    } else if (node.type === "condition") {
      if (
        node.rules.some((r) =>
          r.conditions.some((cond) => cond.variableId === variableId)
        )
      ) {
        usages.push({
          nodeId: node.id,
          nodeTitle: node.title,
          location: "condition_rule"
        });
      }
    }
  }
  return usages;
}

export function findUnusedVariables(bundle: StoryBundle): Set<string> {
  const unused = new Set<string>();
  for (const id of Object.keys(bundle.project.variables)) {
    if (findVariableUsages(bundle, id).length === 0) {
      unused.add(id);
    }
  }
  return unused;
}

export function renameVariableId(
  bundle: StoryBundle,
  oldId: string,
  rawNewId: string
): { bundle: StoryBundle; renamed: boolean; error?: string } {
  const newId = sanitizeAssetSlug(rawNewId);
  if (!newId) return { bundle, renamed: false, error: "새 ID가 비어 있습니다." };
  if (!bundle.project.variables[oldId]) {
    return { bundle, renamed: false, error: "대상 파라미터를 찾을 수 없습니다." };
  }
  if (oldId === newId) return { bundle, renamed: false };
  if (bundle.project.variables[newId]) {
    return { bundle, renamed: false, error: `파라미터 ID '${newId}'가 이미 존재합니다.` };
  }

  const nextVars = { ...bundle.project.variables };
  nextVars[newId] = nextVars[oldId]!;
  delete nextVars[oldId];

  const mapEffects = (effects?: ParameterEffect[]) =>
    effects?.map((e) => (e.variableId === oldId ? { ...e, variableId: newId } : e));
  const mapConds = (conds?: ParameterCondition[]) =>
    conds?.map((c) => (c.variableId === oldId ? { ...c, variableId: newId } : c));

  return {
    renamed: true,
    bundle: {
      ...bundle,
      project: { ...bundle.project, variables: nextVars },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((node) => {
          const effects = mapEffects(node.effects);
          if (node.type === "branch") {
            return {
              ...node,
              effects,
              choices: node.choices.map((c) => ({
                ...c,
                conditions: mapConds(c.conditions)
              }))
            };
          }
          if (node.type === "condition") {
            return {
              ...node,
              effects,
              rules: node.rules.map((r) => ({
                ...r,
                conditions: mapConds(r.conditions) ?? []
              }))
            };
          }
          return { ...node, effects };
        })
      }
    }
  };
}

export function removeVariableSafe(
  bundle: StoryBundle,
  variableId: string
): StoryBundle {
  if (!bundle.project.variables[variableId]) return bundle;
  const nextVars = { ...bundle.project.variables };
  delete nextVars[variableId];

  const stripEffects = (effects?: ParameterEffect[]) => {
    if (!effects) return undefined;
    const filtered = effects.filter((e) => e.variableId !== variableId);
    return filtered.length > 0 ? filtered : undefined;
  };
  const stripConds = (conds?: ParameterCondition[]) => {
    if (!conds) return undefined;
    const filtered = conds.filter((c) => c.variableId !== variableId);
    return filtered.length > 0 ? filtered : undefined;
  };

  return {
    ...bundle,
    project: { ...bundle.project, variables: nextVars },
    graph: {
      ...bundle.graph,
      nodes: bundle.graph.nodes.map((node) => {
        const effects = stripEffects(node.effects);
        if (node.type === "branch") {
          return {
            ...node,
            effects,
            choices: node.choices.map((c) => ({
              ...c,
              conditions: stripConds(c.conditions)
            }))
          };
        }
        if (node.type === "condition") {
          return {
            ...node,
            effects,
            rules: node.rules.map((r) => ({
              ...r,
              conditions: r.conditions.filter((c) => c.variableId !== variableId)
            }))
          };
        }
        return { ...node, effects };
      })
    }
  };
}
