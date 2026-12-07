import React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { GraphNode } from "@branchcut/core";
import {
  FileText,
  GitBranch,
  GitFork,
  Skull,
  Sparkles,
  AlertTriangle,
  AlertCircle,
  Flag,
  Zap,
  RotateCcw
} from "lucide-react";
import { CopyButton } from "./CopyButton.js";

export interface StoryNodeData extends Record<string, unknown> {
  node: GraphNode;
  isStart: boolean;
  beatCount?: number;
  errorCount: number;
  warningCount: number;
  chapterTitle?: string;
  chapterColor?: string;
  external?: boolean;
  inbound?: string[];
  english?: boolean;
}

export const StoryNodeCard: React.FC<NodeProps> = ({ data, selected }) => {
  const { node, isStart, beatCount, errorCount, warningCount, chapterTitle, chapterColor, external, inbound, english } =
    data as StoryNodeData;

  const variant =
    node.type === "scene"
      ? "scene"
      : node.type === "branch"
      ? "branch"
      : node.type === "condition"
      ? "condition"
      : node.endingType === "game_over"
      ? "gameover"
      : "ending";

  const effectCount = node.effects?.length ?? 0;

  return (
    <div
      className={`ed-node ed-node-${variant} ${selected ? "ed-node-selected" : ""} ${external ? "ed-node-external" : ""}`}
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
          {variant === "condition" && <GitFork size={13} />}
          {variant === "gameover" && <Skull size={13} />}
          {variant === "ending" && <Sparkles size={13} />}
        </span>
        <span className="ed-node-type">
          {variant === "scene"
            ? "SCENE"
            : variant === "branch"
            ? "BRANCH"
            : variant === "condition"
            ? "CONDITION"
            : variant === "gameover"
            ? "GAME OVER"
            : "ENDING"}
        </span>
        {chapterTitle && <span className="ed-node-chapter" style={{ color: chapterColor }}>{chapterTitle}</span>}
        {external && <span className="ed-node-chapter">{english ? "External chapter · read only" : "외부 챕터 · 읽기 전용"}</span>}
        {effectCount > 0 && (
          <span className="ed-node-effect-pill" title={`파라미터 연산 ${effectCount}개`}>
            <Zap size={9} /> {effectCount}
          </span>
        )}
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
        {!external && inbound && inbound.length > 0 && <div className="ed-node-inbound">← {english ? `From ${inbound[0]}${inbound.length > 1 ? ` + ${inbound.length - 1} more` : ""}` : `${inbound[0]}${inbound.length > 1 ? ` 외 ${inbound.length - 1}곳` : ""}에서 진입`}</div>}
        <div className="ed-node-title">{node.title}</div>
        <div className="ed-node-meta">
          <span className="ed-node-id-group">
            <span className="ed-node-id">{node.id}</span>
            <CopyButton
              text={node.id}
              label={english ? "Node ID" : "노드 ID"}
              english={Boolean(english)}
              size={10}
              compact
              className="nodrag nopan ed-node-id-copy"
            />
          </span>
          {(node.type === "scene" || node.type === "ending") && beatCount !== undefined && (
            <span>{beatCount} beats</span>
          )}
          {node.type === "ending" && <span>{node.endingCode}</span>}
          {(node.type === "branch" ||
            (node.type === "ending" && node.endingType === "game_over")) &&
            node.onRetryFromGameOver && (
              <span className="ed-node-retry-tag" title="재시도 전용 컷신 설정됨">
                <RotateCcw size={9} /> 데자뷔
              </span>
            )}
        </div>

        {!external && node.type === "branch" && (
          <div className="ed-node-choices">
            {node.choices.length === 0 ? (
              <div className="ed-node-choice-empty">선택지 없음 (우측에서 추가)</div>
            ) : (
              node.choices.map((c) => (
                <div key={c.id} className="ed-node-choice-row">
                  <span className="ed-node-choice-text">
                    {c.conditions && c.conditions.length > 0 ? "🔒 " : ""}
                    {c.text}
                  </span>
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

        {!external && node.type === "condition" && (
          <div className="ed-node-choices">
            {node.rules.map((r, i) => (
              <div key={r.id} className="ed-node-choice-row ed-node-rule-row">
                <span className="ed-node-choice-text">
                  {i === 0 ? "IF" : "ELSE IF"} · {r.label || r.id}
                </span>
                <Handle
                  type="source"
                  id={r.id}
                  position={Position.Right}
                  className="ed-handle ed-handle-rule"
                />
              </div>
            ))}
            <div className="ed-node-choice-row ed-node-default-row">
              <span className="ed-node-choice-text">ELSE (기본 경로)</span>
              <Handle
                type="source"
                id="default"
                position={Position.Right}
                className="ed-handle ed-handle-default"
              />
            </div>
          </div>
        )}
      </div>

      {!external && node.type === "scene" && (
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
