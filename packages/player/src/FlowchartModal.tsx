import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  projectFlowchart,
  type FlowchartNodeView,
  type MetaSave,
  type StoryBundle
} from "@branchcut/core";
import {
  Flag,
  GitBranch,
  HelpCircle,
  Play,
  RotateCcw,
  Skull,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { getPlayerCopy } from "./i18n.js";

export interface FlowchartModalProps {
  bundle: StoryBundle;
  meta: MetaSave;
  currentNodeId: string;
  onJumpToNode: (nodeId: string) => void;
  onClose: () => void;
}

const NODE_W = 196;
const NODE_H = 68;
// Column gap (COL_W - NODE_W) must fit a choice label between nodes
const COL_W = 380;
const ROW_H = 104;
const PAD = 40;
const LABEL_MAX = 12;

function kindIcon(kind: FlowchartNodeView["kind"]) {
  if (kind === "start") return <Flag size={14} />;
  if (kind === "branch") return <GitBranch size={14} />;
  if (kind === "ending") return <Sparkles size={14} />;
  return <Skull size={14} />;
}

function truncate(text: string): string {
  return text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1)}…` : text;
}

/**
 * In-game branch map: choice and ending nodes only, auto-laid out by
 * `@branchcut/core`'s `projectFlowchart`. Nodes are fixed; clicking one selects it,
 * and the footer offers restarting from a visited choice or replaying a story ending.
 */
export const FlowchartModal: React.FC<FlowchartModalProps> = ({
  bundle,
  meta,
  currentNodeId,
  onJumpToNode,
  onClose
}) => {
  const [zoom, setZoom] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const focusRef = useRef<HTMLButtonElement | null>(null);
  const copy = useMemo(() => getPlayerCopy(bundle.project.locale), [bundle.project.locale]);

  const projection = useMemo(
    () => projectFlowchart(bundle, meta, currentNodeId),
    [bundle, meta, currentNodeId]
  );

  const totalEndings = projection.nodes.filter((n) => n.kind === "ending").length;
  const seenEndings = projection.nodes.filter(
    (n) => n.kind === "ending" && n.visibility === "visited"
  ).length;

  const width = PAD * 2 + (projection.columns - 1) * COL_W + NODE_W;
  const height = PAD * 2 + (projection.rows - 1) * ROW_H + NODE_H;
  const pos = (n: FlowchartNodeView) => ({
    x: PAD + n.position.x * COL_W,
    y: PAD + n.position.y * ROW_H
  });
  const nodeById = useMemo(
    () => new Map(projection.nodes.map((n) => [n.id, n])),
    [projection.nodes]
  );
  const focusId =
    projection.nodes.find((n) => n.isCurrent)?.id ?? bundle.graph.startNodeId;
  const selected = selectedId ? nodeById.get(selectedId) : undefined;

  useEffect(() => {
    focusRef.current?.scrollIntoView?.({ block: "center", inline: "center" });
  }, []);

  return (
    <div className="bc-fc-backdrop" role="dialog" aria-label={copy.flowchartAria}>
      <div className="bc-fc-modal">
        <div className="bc-fc-header">
          <div>
            <h2 className="bc-fc-title">{copy.flowchartTitle}</h2>
            <p className="bc-fc-subtitle">
              {copy.seenEndingsLabel}{" "}
              <strong>
                {seenEndings} / {totalEndings}
              </strong>
            </p>
          </div>
          <div className="bc-fc-legend" aria-hidden="true">
            <span className="bc-fc-legend-item bc-fc-kind-branch">{copy.legendBranch}</span>
            <span className="bc-fc-legend-item bc-fc-kind-ending">{copy.legendEnding}</span>
            <span className="bc-fc-legend-item bc-fc-kind-game_over">{copy.legendGameOver}</span>
            <span className="bc-fc-legend-item bc-fc-node-masked">{copy.legendMasked}</span>
          </div>
          <div className="bc-fc-actions">
            <button
              type="button"
              className="bc-icon-btn"
              onClick={() => setZoom((z) => Math.max(0.3, Number((z - 0.15).toFixed(2))))}
              aria-label={copy.zoomOutAria}
            >
              <ZoomOut size={16} />
            </button>
            <span className="bc-fc-zoom">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="bc-icon-btn"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))}
              aria-label={copy.zoomInAria}
            >
              <ZoomIn size={16} />
            </button>
            <button
              type="button"
              className="bc-icon-btn bc-fc-close"
              onClick={onClose}
              aria-label={copy.closeAria}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="bc-fc-viewport" onClick={() => setSelectedId(null)}>
          {/* Sized wrapper so the scroll area matches the scaled canvas */}
          <div style={{ width: width * zoom, height: height * zoom, margin: "0 auto" }}>
            <div
              className="bc-fc-canvas"
              style={{ width, height, transform: `scale(${zoom})`, transformOrigin: "top left" }}
            >
              <svg className="bc-fc-svg" width={width} height={height}>
                <defs>
                  <marker id="bc-fc-arrow-taken" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#f59e0b" />
                  </marker>
                  <marker id="bc-fc-arrow-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="#475569" />
                  </marker>
                </defs>
                {projection.edges.map((edge) => {
                  const s = nodeById.get(edge.source);
                  const t = nodeById.get(edge.target);
                  if (!s || !t) return null;
                  const sp = pos(s);
                  const tp = pos(t);
                  const x1 = sp.x + NODE_W;
                  const y1 = sp.y + NODE_H / 2;
                  const x2 = tp.x - 2;
                  const y2 = tp.y + NODE_H / 2;
                  const bend = Math.max(60, Math.abs(x2 - x1) / 2);
                  const c1x = x1 + bend;
                  const c2x = x2 - bend;
                  // Cubic bezier midpoint (t = 0.5) for the label
                  const mx = (x1 + 3 * c1x + 3 * c2x + x2) / 8;
                  const my = (y1 + y2) / 2;
                  return (
                    <g key={edge.id}>
                      <path
                        d={`M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={edge.taken ? "#f59e0b" : "#475569"}
                        strokeWidth={edge.taken ? 2.5 : 1.8}
                        strokeDasharray={edge.taken ? undefined : "6 5"}
                        markerEnd={`url(#${edge.taken ? "bc-fc-arrow-taken" : "bc-fc-arrow-open"})`}
                      />
                      {s.kind !== "start" && (
                        <text
                          x={mx}
                          y={my - 6}
                          textAnchor="middle"
                          className={`bc-fc-edge-label ${edge.label ? "" : "bc-fc-edge-label-masked"}`}
                        >
                          {edge.label ? truncate(edge.label) : "???"}
                          {edge.label && <title>{edge.label}</title>}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {projection.nodes.map((node) => {
                const p = pos(node);
                const classes = [
                  "bc-fc-node",
                  `bc-fc-kind-${node.kind}`,
                  node.visibility === "masked" ? "bc-fc-node-masked" : "",
                  node.jumpable || node.replayable ? "bc-fc-node-actionable" : "",
                  node.isCurrent ? "bc-fc-node-current" : "",
                  node.id === selectedId ? "bc-fc-node-selected" : ""
                ].join(" ");
                return (
                  <button
                    key={node.id}
                    ref={node.id === focusId ? focusRef : undefined}
                    type="button"
                    className={classes}
                    style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
                    aria-pressed={node.id === selectedId}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedId(node.id);
                    }}
                  >
                    <span className="bc-fc-node-top">
                      <span className="bc-fc-node-icon">
                        {node.visibility === "masked" && node.kind !== "start" ? (
                          <HelpCircle size={14} />
                        ) : (
                          kindIcon(node.kind)
                        )}
                      </span>
                      <span>{copy.kindBadge[node.kind]}</span>
                      {node.visibility === "visited" && node.kind === "branch" && (
                        <span className="bc-fc-node-meta">
                          {node.choicesTaken} / {node.choiceCount}
                        </span>
                      )}
                      {node.visibility === "visited" && node.endingCode && (
                        <span className="bc-fc-node-meta">{node.endingCode}</span>
                      )}
                    </span>
                    <span className="bc-fc-node-title">
                      {node.kind === "start" ? copy.startNodeLabel : node.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="bc-fc-footer" aria-live="polite">
          {!selected ? (
            <span className="bc-fc-hint">
              {copy.flowchartHint}
            </span>
          ) : (
            <>
              <div className="bc-fc-footer-info">
                <span className={`bc-fc-footer-badge bc-fc-kind-${selected.kind}`}>
                  {copy.kindBadge[selected.kind]}
                </span>
                <strong className="bc-fc-footer-title">
                  {selected.kind === "start" ? copy.startNodeLabel : selected.title}
                </strong>
                <span className="bc-fc-hint">
                  {selected.visibility === "masked"
                    ? copy.maskedNodeHint
                    : selected.kind === "branch"
                      ? copy.choicesTakenHint(selected.choicesTaken ?? 0, selected.choiceCount ?? 0)
                      : selected.kind === "game_over"
                        ? copy.gameOverNoReplayHint
                        : ""}
                </span>
              </div>
              {selected.jumpable && (
                <button
                  type="button"
                  className="bc-btn bc-btn-amber"
                  onClick={() => onJumpToNode(selected.id)}
                >
                  <RotateCcw size={16} />
                  {selected.kind === "start" ? copy.restartFromBeginning : copy.restartHere}
                </button>
              )}
              {selected.replayable && (
                <button
                  type="button"
                  className="bc-btn bc-btn-emerald"
                  onClick={() => onJumpToNode(selected.id)}
                >
                  <Play size={16} /> {copy.replayEnding}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
