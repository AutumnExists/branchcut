import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  PackageCheck,
  Rocket,
  Sparkles,
  X
} from "lucide-react";
import {
  analyzeRequiredAssets,
  type StoryBundle,
  type ValidationResult
} from "@branchcut/core";
import type {
  ExportTargetInfo,
  WorkspaceExportResponse
} from "../workspaceApi.js";

export interface ExportModalProps {
  bundle: StoryBundle;
  validation: ValidationResult;
  workspaceAvailable: boolean;
  activeWorkspaceProjectId: string | null;
  targets: ExportTargetInfo[];
  onRunWorkspaceExport: (target: "web" | "godot4") => Promise<WorkspaceExportResponse>;
  onClose: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  bundle,
  validation,
  workspaceAvailable,
  activeWorkspaceProjectId,
  targets,
  onRunWorkspaceExport,
  onClose
}) => {
  const [selectedTarget, setSelectedTarget] = useState<"web" | "godot4">("web");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<WorkspaceExportResponse | null>(null);

  const assetReport = useMemo(() => analyzeRequiredAssets(bundle), [bundle]);
  const activeTarget = targets.find((t) => t.id === selectedTarget) ?? targets[0];

  const canExportNow =
    workspaceAvailable &&
    Boolean(activeWorkspaceProjectId) &&
    validation.valid &&
    Boolean(activeTarget?.available) &&
    !busy;

  const handleExport = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await onRunWorkspaceExport(selectedTarget);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div
        className="ed-modal ed-modal-lg"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="게임 릴리즈 내보내기"
      >
        <div className="ed-modal-header">
          <div className="ed-modal-title">
            <Rocket size={18} />
            <div>
              <h2>게임 릴리즈 내보내기 (Universal Exporter)</h2>
              <p>
                불필요한 개발 파일·에디터·미사용 에셋·중복 JSON을 모두 제외하고, 실행에 꼭
                필요한 파일만 클린 배포 패키지로 생성합니다.
              </p>
            </div>
          </div>
          <button type="button" className="ed-btn ed-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="ed-modal-body">
          {/* 1. Preflight summary */}
          <div className="ed-export-preflight">
            <div className={`ed-stat-card ${validation.valid ? "ok" : "err"}`}>
              <div className="ed-stat-label">무결성 검증 (8규칙)</div>
              <div className="ed-stat-value">
                {validation.valid ? (
                  <>
                    <CheckCircle2 size={15} /> 통과 (오류 0 · 경고 {validation.warnings.length})
                  </>
                ) : (
                  <>
                    <AlertCircle size={15} /> 오류 {validation.errors.length}건 (내보내기 차단)
                  </>
                )}
              </div>
            </div>

            <div className="ed-stat-card">
              <div className="ed-stat-label">필수 에셋 Tree-Shaking</div>
              <div className="ed-stat-value">
                <Sparkles size={15} />
                {assetReport.requiredAssetFiles.length} / {assetReport.totalRegisteredFiles}개
                복사
              </div>
              <div className="ed-stat-sub">
                미사용 에셋 {assetReport.unusedAssetFiles.length}개 · 고아 씬{" "}
                {assetReport.orphanSceneRefs.length}개 자동 제외
              </div>
            </div>
          </div>

          {!activeWorkspaceProjectId && (
            <div className="ed-callout ed-callout-warn">
              현재 열린 프로젝트는 <code>projects/</code> 워크스페이스 프로젝트가 아닙니다.
              상단 <strong>[프로젝트]</strong>에서 <code>projects/&lt;id&gt;/</code> 게임을
              열거나 생성한 뒤 내보내기를 실행하세요.
            </div>
          )}

          {/* 2. Target Plugin Cards */}
          <div className="ed-section-label">배포 타깃 선택</div>
          <div className="ed-target-grid">
            {targets.map((t) => {
              const selected = t.id === selectedTarget;
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`ed-target-card ${selected ? "selected" : ""} ${
                    t.available ? "" : "planned"
                  }`}
                  onClick={() => setSelectedTarget(t.id)}
                >
                  <div className="ed-target-head">
                    <strong>{t.name}</strong>
                    <span className={`ed-stage-pill ${t.available ? "ready" : "soon"}`}>
                      {t.available ? `${t.stage} · 사용 가능` : `${t.stage} · 예정`}
                    </span>
                  </div>
                  <p className="ed-target-desc">{t.summary}</p>
                  <div className="ed-target-tags">
                    {t.platforms.map((pl) => (
                      <span key={pl} className="ed-mini-tag">
                        {pl}
                      </span>
                    ))}
                  </div>
                  <div className="ed-target-out">
                    출력 구성: <code>{t.outputDescription}</code>
                  </div>
                </button>
              );
            })}
          </div>

          {error && <div className="ed-callout ed-callout-err">{error}</div>}

          {/* 3. Export Result */}
          {result && (
            <div className="ed-export-result">
              <div className="ed-export-result-head">
                <PackageCheck size={18} />
                <div>
                  <strong>
                    클린 릴리즈 빌드 완료 ({(result.totalBytes / 1024).toFixed(1)} KB ·{" "}
                    {result.durationMs}ms)
                  </strong>
                  <div className="ed-export-path">{result.outputDir}</div>
                </div>
                {result.zipDownloadUrl && (
                  <a
                    className="ed-btn ed-btn-primary"
                    href={result.zipDownloadUrl}
                    download
                  >
                    <Download size={14} /> 배포용 ZIP 다운로드
                  </a>
                )}
              </div>
              <div className="ed-export-result-stats">
                <span>
                  포함 파일 총 <strong>{result.copiedFiles.length}개</strong> (런타임·데이터
                  4개 + 필수 에셋 {result.stats.requiredFilesCount}개)
                </span>
                <span>
                  제외됨: 미사용 에셋 {result.stats.unusedFilesCount}개 · 고아 씬{" "}
                  {result.stats.orphanSceneRefs.length}개
                </span>
              </div>
              {result.missingAssetFiles.length > 0 && (
                <div className="ed-callout ed-callout-warn">
                  디스크에서 누락된 에셋 {result.missingAssetFiles.length}건:{" "}
                  {result.missingAssetFiles.slice(0, 5).join(", ")}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="ed-modal-footer">
          <div className="ed-footer-hint">
            CLI에서도 동일하게 실행 가능:{" "}
            <code>
              npm run export -- {activeWorkspaceProjectId ?? "<project-id>"} --zip
            </code>
          </div>
          <div className="ed-footer-actions">
            <button type="button" className="ed-btn" onClick={onClose}>
              닫기
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-primary"
              disabled={!canExportNow}
              onClick={handleExport}
            >
              <Rocket size={14} />{" "}
              {busy
                ? "내보내는 중..."
                : activeTarget?.available
                ? `${activeTarget.id.toUpperCase()} 클린 빌드 생성`
                : "Stage 2 구현 예정"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
