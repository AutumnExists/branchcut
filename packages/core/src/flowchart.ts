import type {
  EndingType,
  GraphNode,
  MetaSave,
  Position,
  StoryBundle
} from "./types.js";

export type FlowchartVisibility = "visited" | "masked";

export interface FlowchartNodeView {
  id: string;
  visibility: FlowchartVisibility;
  type: GraphNode["type"] | "unknown";
  title: string;
  chapter?: string;
  endingType?: EndingType;
  endingCode?: string;
  position: Position;
  isCurrent: boolean;
  isStart: boolean;
  jumpable: boolean;
}

export interface FlowchartEdgeView {
  id: string;
  source: string;
  target: string;
  label?: string;
  choiceId?: string;
  taken: boolean;
  targetMasked: boolean;
}

export interface FlowchartProjection {
  nodes: FlowchartNodeView[];
  edges: FlowchartEdgeView[];
}

/**
 * Projects `graph.json` into the spoiler-safe In-Game Flowchart view per spec §4.2:
 * - Visited nodes: full details; `branch` nodes and `startNodeId` are jumpable.
 * - Unvisited nodes directly adjacent to a visited `branch` node: shown as `???` silhouettes.
 * - Deeper unvisited nodes beyond `???`: completely hidden (omitted).
 */
export function projectFlowchart(
  bundle: StoryBundle,
  meta: MetaSave,
  currentNodeId?: string
): FlowchartProjection {
  const visitedSet = new Set(meta.visitedNodeIds);
  const selectedSet = new Set(meta.selectedChoiceIds);
  const nodeMap = new Map<string, GraphNode>();

  for (const node of bundle.graph.nodes) {
    nodeMap.set(node.id, node);
  }

  // Discover nodes directly connected to a visited branch node (1-hop frontier)
  const maskedSet = new Set<string>();
  for (const node of bundle.graph.nodes) {
    if (!visitedSet.has(node.id)) continue;
    if (node.type === "branch") {
      for (const choice of node.choices) {
        if (!visitedSet.has(choice.targetNodeId) && nodeMap.has(choice.targetNodeId)) {
          maskedSet.add(choice.targetNodeId);
        }
      }
    }
  }

  const visibleNodes: FlowchartNodeView[] = [];
  for (let i = 0; i < bundle.graph.nodes.length; i++) {
    const node = bundle.graph.nodes[i]!;
    const fallbackPos: Position = node.position ?? { x: i * 260, y: 120 };

    if (visitedSet.has(node.id)) {
      const isStart = node.id === bundle.graph.startNodeId;
      visibleNodes.push({
        id: node.id,
        visibility: "visited",
        type: node.type,
        title: node.title,
        chapter: node.chapter,
        endingType: node.type === "ending" ? node.endingType : undefined,
        endingCode: node.type === "ending" ? node.endingCode : undefined,
        position: fallbackPos,
        isCurrent: node.id === currentNodeId,
        isStart,
        jumpable: node.type === "branch" || isStart
      });
    } else if (maskedSet.has(node.id)) {
      visibleNodes.push({
        id: node.id,
        visibility: "masked",
        type: "unknown",
        title: "???",
        position: fallbackPos,
        isCurrent: false,
        isStart: false,
        jumpable: false
      });
    }
  }

  const edges: FlowchartEdgeView[] = [];
  for (const node of bundle.graph.nodes) {
    if (!visitedSet.has(node.id)) continue;

    if (node.type === "scene") {
      if (visitedSet.has(node.nextNodeId)) {
        edges.push({
          id: `${node.id}->${node.nextNodeId}`,
          source: node.id,
          target: node.nextNodeId,
          taken: true,
          targetMasked: false
        });
      }
    } else if (node.type === "branch") {
      for (const choice of node.choices) {
        const targetVisited = visitedSet.has(choice.targetNodeId);
        const targetMasked = maskedSet.has(choice.targetNodeId);
        if (!targetVisited && !targetMasked) continue;
        const taken = selectedSet.has(choice.id);
        edges.push({
          id: `${node.id}:${choice.id}->${choice.targetNodeId}`,
          source: node.id,
          target: choice.targetNodeId,
          label: taken ? choice.text : "???",
          choiceId: choice.id,
          taken,
          targetMasked
        });
      }
    }
  }

  return { nodes: visibleNodes, edges };
}
