import React, { useMemo, useState } from "react";
import {
  projectFlowchart,
  type FlowchartNodeView,
  type MetaSave,
  type StoryBundle
} from "@branchcut/core";
import {
  GitBranch,
  GitFork,
  Skull,
  Sparkles,
  FileText,
  HelpCircle,
  X,
  RotateCcw,
  ZoomIn,
  ZoomOut
} from "lucide-react";

export interface FlowchartModalProps {
  bundle: StoryBundle;
  meta: MetaSave;
  currentNodeId: string;
  onJumpToNode: (nodeId: string) => void;
  onClose: () => void;
}

const NODE_W = 210;
const NODE_H = 74;

function nodeTypeIcon(node: FlowchartNodeView) {
  if (node.visibility === "masked") return <HelpCircle size={15} />;
  if (node.type === "branch") return <GitBranch size={15} />;
  if (node.type === "condition") return <GitFork size={15} />;
  if (node.type === "ending") {
    return node.endingType === "game_over" ? <Skull size={15} /> : <Sparkles size={15} />;
  }
  return <FileText size={15} />;
}

function nodeClassName(node: FlowchartNodeView): string {
  const parts = ["bc-fc-node"];
  if (node.visibility === "masked") {
    parts.push("bc-fc-node-masked");
  } else if (node.type === "branch") {
    parts.push("bc-fc-node-branch");
  } else if (node.type === "condition") {
    parts.push("bc-fc-node-condition");
  } else if (node.type === "ending") {
    parts.push(
      node.endingType === "game_over" ? "bc-fc-node-gameover" : "bc-fc-node-ending"
    );
  } else {
    parts.push("bc-fc-node-scene");
  }
  if (node.isCurrent) parts.push("bc-fc-node-current");
  if (node.jumpable) parts.push("bc-fc-node-jumpable");
  return parts.join(" ");
}

/**
 * Interactive In-Game Flowchart UI rendered directly from `graph.json`
 * through `@branchcut/core`'s fog-of-war `projectFlowchart`.
 */
export const FlowchartModal: React.FC<FlowchartModalProps> = ({
  bundle,
  meta,
  currentNodeId,
  onJumpToNode,
  onClose
}) => {
  const [zoom, setZoom] = useState(0.88);
  const projection = useMemo(
    () => projectFlowchart(bundle, meta, currentNodeId),
    [bundle, meta, currentNodeId]
  );

  const totalEndings = useMemo(
    () =>
      bundle.graph.nodes.filter(
        (n) => n.type === "ending" && n.endingType === "ending"
      ).length,
    [bundle]
  );

  const bounds = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of projection.nodes) {
      minX = Math.min(minX, n.position.x);
      minY = Math.min(minY, n.position.y);
      maxX = Math.max(maxX, n.position.x + NODE_W);
      maxY = Math.max(maxY, n.position.y + NODE_H);
    }
    if (!Number.isFinite(minX)) {
      return { offsetX: 0, offsetY: 0, width: 900, height: 500 };
    }
    const pad = 80;
    return {
      offsetX: -minX + pad,
      offsetY: -minY + pad,
      width: Math.max(820, maxX - minX + pad * 2),
      height: Math.max(460, maxY - minY + pad * 2)
    };
  }, [projection.nodes]);

  const nodePosMap = useMemo(() => {
    const map = new Map<string, { x: number; y: number }>();
    for (const n of projection.nodes) {
      map.set(n.id, {
        x: n.position.x + bounds.offsetX,
        y: n.position.y + bounds.offsetY
      });
    }
    return map;
  }, [projection.nodes, bounds]);

  return (
    <div className="bc-fc-backdrop" role="dialog" aria-label="분기 지도">
      <div className="bc-fc-modal">
        <div className="bc-fc-header">
          <div>
            <h2 className="bc-fc-title">분기 지도 (Flowchart)</h2>
            <p className="bc-fc-subtitle">
              방문한 분기점을 클릭하면 해당 시점으로 즉시 회귀합니다 · 엔딩{" "}
              <strong>
                {meta.unlockedEndings.length} / {totalEndings}
              </strong>{" "}
              · 방문 노드{" "}
              <strong>
                {meta.visitedNodeIds.length} / {bundle.graph.nodes.length}
              </strong>{" "}
              · 함정 회귀 <strong>{meta.gameOverCount}회</strong>
            </p>
          </div>
          <div className="bc-fc-actions">
            <button
              type="button"
              className="bc-icon-btn"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.12).toFixed(2))))}
              aria-label="축소"
            >
              <ZoomOut size={16} />
            </button>
            <span className="bc-fc-zoom">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="bc-icon-btn"
              onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.12).toFixed(2))))}
              aria-label="확대"
            >
              <ZoomIn size={16} />
            </button>
            <button
              type="button"
              className="bc-icon-btn bc-fc-close"
              onClick={onClose}
              aria-label="닫기"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="bc-fc-viewport">
          <div
            className="bc-fc-canvas"
            style={{
              width: bounds.width,
              height: bounds.height,
              transform: `scale(${zoom})`,
              transformOrigin: "top left"
            }}
          >
            <svg
              className="bc-fc-svg"
              width={bounds.width}
              height={bounds.height}
            >
              {projection.edges.map((edge) => {
                const s = nodePosMap.get(edge.source);
                const t = nodePosMap.get(edge.target);
                if (!s || !t) return null;
                const x1 = s.x + NODE_W;
                const y1 = s.y + NODE_H / 2;
                const x2 = t.x;
                const y2 = t.y + NODE_H / 2;
                const cx = (x1 + x2) / 2;
                const d = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
                return (
                  <g key={edge.id}>
                    <path
                      d={d}
                      fill="none"
                      stroke={edge.taken ? "#f59e0b" : "#475569"}
                      strokeWidth={edge.taken ? 2.5 : 2}
                      strokeDasharray={edge.taken ? undefined : "6 5"}
                    />
                  </g>
                );
              })}
            </svg>

            {projection.nodes.map((node) => {
              const pos = nodePosMap.get(node.id);
              if (!pos) return null;
              return (
                <button
                  key={node.id}
                  type="button"
                  disabled={!node.jumpable}
                  className={nodeClassName(node)}
                  style={{
                    left: pos.x,
                    top: pos.y,
                    width: NODE_W,
                    height: NODE_H
                  }}
                  onClick={() => {
                    if (node.jumpable) {
                      onJumpToNode(node.id);
                    }
                  }}
                >
                  <div className="bc-fc-node-top">
                    <span className="bc-fc-node-icon">{nodeTypeIcon(node)}</span>
                    <span className="bc-fc-node-type">
                      {node.visibility === "masked"
                        ? "UNEXPLORED"
                        : node.type === "ending"
                        ? node.endingType === "game_over"
                          ? "GAME OVER"
                          : "ENDING"
                        : node.type.toUpperCase()}
                    </span>
                    {node.jumpable && (
                      <span className="bc-fc-jump-pill">
                        <RotateCcw size={11} /> 점프
                      </span>
                    )}
                  </div>
                  <div className="bc-fc-node-title">{node.title}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
