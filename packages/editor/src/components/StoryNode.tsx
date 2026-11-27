import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { GraphNode } from "@branchcut/core";
import {
  FileText,
  GitBranch,
  Skull,
  Sparkles,
  AlertTriangle,
  AlertCircle,
  Flag
} from "lucide-react";

export interface StoryNodeData extends Record<string, unknown> {
  node: GraphNode;
  isStart: boolean;
  beatCount?: number;
  errorCount: number;
  warningCount: number;
}

export const StoryNodeCard: React.FC<NodeProps> = ({ data, selected }) => {
  const { node, isStart, beatCount, errorCount, warningCount } =
    data as StoryNodeData;

  const variant =
    node.type === "scene"
      ? "scene"
      : node.type === "branch"
      ? "branch"
      : node.endingType === "game_over"
      ? "gameover"
      : "ending";

  return (
    <div
      className={`ed-node ed-node-${variant} ${selected ? "ed-node-selected" : ""}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="ed-handle ed-handle-in"
      />

      <div className="ed-node-header">
        <span className="ed-node-icon">
          {variant === "scene" && <FileText size={13} />}
          {variant === "branch" && <GitBranch size={13} />}
          {variant === "gameover" && <Skull size={13} />}
          {variant === "ending" && <Sparkles size={13} />}
        </span>
        <span className="ed-node-type">
          {variant === "scene"
            ? "SCENE"
            : variant === "branch"
            ? "BRANCH"
            : variant === "gameover"
            ? "GAME OVER"
            : "ENDING"}
        </span>
        {node.chapter && <span className="ed-node-chapter">{node.chapter}</span>}
        {isStart && (
          <span className="ed-node-start" title="시작 노드">
            <Flag size={10} /> START
          </span>
        )}
        {errorCount > 0 && (
          <span className="ed-node-badge ed-badge-err" title={`${errorCount}개 오류`}>
            <AlertCircle size={11} /> {errorCount}
          </span>
        )}
        {errorCount === 0 && warningCount > 0 && (
          <span className="ed-node-badge ed-badge-warn" title={`${warningCount}개 경고`}>
            <AlertTriangle size={11} /> {warningCount}
          </span>
        )}
      </div>

      <div className="ed-node-body">
        <div className="ed-node-title">{node.title}</div>
        <div className="ed-node-meta">
          <span className="ed-node-id">{node.id}</span>
          {node.type !== "branch" && beatCount !== undefined && (
            <span>{beatCount} beats</span>
          )}
          {node.type === "ending" && <span>{node.endingCode}</span>}
        </div>

        {node.type === "branch" && (
          <div className="ed-node-choices">
            {node.choices.length === 0 ? (
              <div className="ed-node-choice-empty">선택지 없음 (우측에서 추가)</div>
            ) : (
              node.choices.map((c) => (
                <div key={c.id} className="ed-node-choice-row">
                  <span className="ed-node-choice-text">{c.text}</span>
                  <Handle
                    type="source"
                    id={c.id}
                    position={Position.Right}
                    className="ed-handle ed-handle-choice"
                  />
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {node.type === "scene" && (
        <Handle
          type="source"
          id="next"
          position={Position.Right}
          className="ed-handle ed-handle-out"
        />
      )}
    </div>
  );
};
