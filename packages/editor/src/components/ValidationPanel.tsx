import React from "react";
import type { ValidationResult } from "@branchcut/core";
import { AlertCircle, AlertTriangle, CheckCircle2, X } from "lucide-react";

export interface ValidationPanelProps {
  validation: ValidationResult;
  onSelectNode: (nodeId: string) => void;
  onClose: () => void;
}

export const ValidationPanel: React.FC<ValidationPanelProps> = ({
  validation,
  onSelectNode,
  onClose
}) => {
  return (
    <section className="ed-val-drawer" aria-label="그래프 정적 검증 결과">
      <div className="ed-val-header">
        <div className="ed-val-summary">
          <strong>8대 그래프 정적 검증기</strong>
          <span>
            오류 {validation.errors.length} · 경고 {validation.warnings.length}
          </span>
        </div>
        <button type="button" className="ed-icon-mini" onClick={onClose}>
          <X size={14} />
        </button>
      </div>
      <div className="ed-val-list">
        {validation.issues.length === 0 ? (
          <div className="ed-val-ok">
            <CheckCircle2 size={15} />
            모든 검사 통과 (시작 노드, 막다른 길, 깨진 참조, 에셋, 순환, 고아 노드, 무분기 게임오버)
          </div>
        ) : (
          validation.issues.map((issue, idx) => (
            <button
              key={idx}
              type="button"
              className={`ed-val-item ed-val-${issue.severity}`}
              onClick={() => {
                if (issue.nodeId) onSelectNode(issue.nodeId);
              }}
            >
              {issue.severity === "error" ? (
                <AlertCircle size={14} />
              ) : (
                <AlertTriangle size={14} />
              )}
              <span className="ed-val-code">{issue.code}</span>
              <span className="ed-val-msg">{issue.message}</span>
              {issue.nodeId && <span className="ed-val-target">→ {issue.nodeId}</span>}
            </button>
          ))
        )}
      </div>
    </section>
  );
};
