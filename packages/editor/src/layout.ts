import dagre from "@dagrejs/dagre";
import type { StoryBundle } from "@branchcut/core";

const NODE_WIDTH = 248;
const NODE_HEIGHT = 112;

export function autoLayoutBundle(bundle: StoryBundle): StoryBundle {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: "LR", ranksep: 105, nodesep: 64 });
  g.setDefaultEdgeLabel(() => ({}));

  for (const node of bundle.graph.nodes) {
    const extraRows =
      node.type === "branch"
        ? Math.max(0, node.choices.length - 1)
        : node.type === "condition"
        ? node.rules.length
        : 0;
    g.setNode(node.id, {
      width: NODE_WIDTH,
      height: NODE_HEIGHT + extraRows * 26
    });
  }

  for (const node of bundle.graph.nodes) {
    if (node.type === "scene" && node.nextNodeId) {
      g.setEdge(node.id, node.nextNodeId);
    } else if (node.type === "branch") {
      for (const c of node.choices) {
        if (c.targetNodeId) g.setEdge(node.id, c.targetNodeId);
      }
    } else if (node.type === "condition") {
      for (const r of node.rules) {
        if (r.targetNodeId) g.setEdge(node.id, r.targetNodeId);
      }
      if (node.defaultTargetNodeId) {
        g.setEdge(node.id, node.defaultTargetNodeId);
      }
    }
  }

  dagre.layout(g);

  return {
    ...bundle,
    graph: {
      ...bundle.graph,
      nodes: bundle.graph.nodes.map((node) => {
        const laid = g.node(node.id);
        if (!laid) return node;
        return {
          ...node,
          position: {
            x: Math.round(laid.x - laid.width / 2),
            y: Math.round(laid.y - laid.height / 2)
          }
        };
      })
    }
  };
}
