import type { GraphNode, MetaSave, Position, StoryBundle } from "./types.js";

export type FlowchartVisibility = "visited" | "masked";

/** `start` is the story's entry point when it is a scene/condition node. */
export type FlowchartNodeKind = "start" | "branch" | "ending" | "game_over";

export interface FlowchartNodeView {
  id: string;
  kind: FlowchartNodeKind;
  visibility: FlowchartVisibility;
  /** `???` while masked, so spoilers never reach the runtime UI. */
  title: string;
  endingCode?: string;
  /** Grid cell: `x` = column (story depth, left to right), `y` = row. Runtimes scale it to pixels. */
  position: Position;
  isCurrent: boolean;
  /** Visited branch or start: the player can restart from here. */
  jumpable: boolean;
  /** Visited story ending: the player can replay its ending sequence. */
  replayable: boolean;
  choiceCount?: number;
  choicesTaken?: number;
}

export interface FlowchartEdgeView {
  id: string;
  source: string;
  target: string;
  /** Texts of the selected choices along this arrow; undefined while none was picked (runtimes show `???`). */
  label?: string;
  taken: boolean;
}

export interface FlowchartProjection {
  nodes: FlowchartNodeView[];
  edges: FlowchartEdgeView[];
  columns: number;
  rows: number;
}

function passThroughTargets(node: GraphNode): string[] {
  if (node.type === "scene") return [node.nextNodeId];
  if (node.type === "condition") {
    return [...node.rules.map((r) => r.targetNodeId), node.defaultTargetNodeId];
  }
  return [];
}

/** Follows scene/condition nodes until the first branch or ending nodes. */
function resolveStops(nodeMap: Map<string, GraphNode>, fromIds: string[]): string[] {
  const stops: string[] = [];
  const seen = new Set<string>();
  const queue = [...fromIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = nodeMap.get(id);
    if (!node) continue;
    if (node.type === "branch" || node.type === "ending") stops.push(id);
    else queue.push(...passThroughTargets(node));
  }
  return stops;
}

/**
 * Projects `graph.json` into the in-game branch map: only branch and ending nodes
 * (plus the start), with scenes/conditions collapsed into arrows. The whole skeleton
 * is always shown, unvisited nodes as `???`, and the layout is computed on the full
 * skeleton so node positions never move as the player discovers more.
 */
export function projectFlowchart(
  bundle: StoryBundle,
  meta: MetaSave,
  currentNodeId?: string
): FlowchartProjection {
  const visited = new Set(meta.visitedNodeIds);
  const selected = new Set(meta.selectedChoiceIds);
  const nodeMap = new Map(bundle.graph.nodes.map((n) => [n.id, n]));
  const startId = bundle.graph.startNodeId;
  const startNode = nodeMap.get(startId);

  const mapNodes = bundle.graph.nodes.filter(
    (n) => n.type === "branch" || n.type === "ending"
  );
  const ids: string[] = mapNodes.map((n) => n.id);
  const hasVirtualStart = startNode !== undefined && !ids.includes(startId);
  if (hasVirtualStart) ids.unshift(startId);

  // Edges, merged per source -> target pair
  const edgeMap = new Map<string, FlowchartEdgeView & { labels: string[] }>();
  const addEdge = (source: string, target: string, taken: boolean, label?: string) => {
    if (source === target) return;
    const key = `${source}->${target}`;
    let edge = edgeMap.get(key);
    if (!edge) {
      edge = { id: key, source, target, taken: false, labels: [] };
      edgeMap.set(key, edge);
    }
    edge.taken ||= taken;
    if (label !== undefined && !edge.labels.includes(label)) edge.labels.push(label);
  };

  if (hasVirtualStart && startNode) {
    for (const stop of resolveStops(nodeMap, passThroughTargets(startNode))) {
      addEdge(startId, stop, visited.has(startId) && visited.has(stop));
    }
  }
  for (const node of mapNodes) {
    if (node.type !== "branch") continue;
    for (const choice of node.choices) {
      const picked = selected.has(choice.id);
      for (const stop of resolveStops(nodeMap, [choice.targetNodeId])) {
        addEdge(node.id, stop, picked && visited.has(stop), picked ? choice.text : undefined);
      }
    }
  }
  const edges: FlowchartEdgeView[] = [...edgeMap.values()].map(({ labels, ...e }) => ({
    ...e,
    label: labels.length > 0 ? labels.join(" · ") : undefined
  }));

  // Columns: shortest depth from the start; unreachable nodes go after the last column
  const depth = new Map<string, number>();
  const rootId = ids.includes(startId) ? startId : ids[0];
  if (rootId !== undefined) {
    depth.set(rootId, 0);
    const queue = [rootId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      for (const e of edges) {
        if (e.source === id && !depth.has(e.target)) {
          depth.set(e.target, depth.get(id)! + 1);
          queue.push(e.target);
        }
      }
    }
  }
  const reachedMax = Math.max(-1, ...depth.values());
  for (const id of ids) if (!depth.has(id)) depth.set(id, reachedMax + 1);
  const columnCount = Math.max(0, ...depth.values()) + 1;

  // Rows: columns left to right, each sorted by the mean row of its earlier-column parents
  const row = new Map<string, number>();
  const columnSizes: number[] = [];
  for (let col = 0; col < columnCount; col++) {
    const inColumn = ids.filter((id) => depth.get(id) === col);
    const key = (id: string) => {
      const parentRows = edges
        .filter((e) => e.target === id && depth.get(e.source)! < col)
        .map((e) => row.get(e.source)!);
      return parentRows.length > 0
        ? parentRows.reduce((a, b) => a + b, 0) / parentRows.length
        : Number.POSITIVE_INFINITY;
    };
    const keys = new Map(inColumn.map((id) => [id, key(id)]));
    inColumn
      .map((id, index) => ({ id, index }))
      .sort((a, b) => keys.get(a.id)! - keys.get(b.id)! || a.index - b.index)
      .forEach(({ id }, r) => row.set(id, r));
    columnSizes.push(inColumn.length);
  }
  const rowCount = Math.max(1, ...columnSizes);

  const nodes: FlowchartNodeView[] = ids.map((id) => {
    const node = nodeMap.get(id)!;
    const col = depth.get(id)!;
    const isVisited = visited.has(id);
    const kind: FlowchartNodeKind =
      id === startId && hasVirtualStart
        ? "start"
        : node.type === "ending"
          ? node.endingType === "game_over"
            ? "game_over"
            : "ending"
          : "branch";
    // Center short columns vertically within the tallest one
    const y = row.get(id)! + (rowCount - columnSizes[col]!) / 2;
    return {
      id,
      kind,
      visibility: isVisited ? "visited" : "masked",
      title: isVisited ? node.title : "???",
      endingCode: isVisited && node.type === "ending" ? node.endingCode : undefined,
      position: { x: col, y },
      isCurrent: id === currentNodeId,
      jumpable: isVisited && (kind === "branch" || kind === "start"),
      replayable: isVisited && kind === "ending",
      ...(node.type === "branch"
        ? {
            choiceCount: node.choices.length,
            choicesTaken: node.choices.filter((c) => selected.has(c.id)).length
          }
        : {})
    };
  });

  return { nodes, edges, columns: columnCount, rows: rowCount };
}
