import React, { useRef } from "react";
import {
  Play,
  PlayCircle,
  FolderOpen,
  Save,
  Upload,
  Download,
  Undo2,
  Redo2,
  Plus,
  LayoutGrid,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  FolderKanban,
  Archive
} from "lucide-react";

export interface ToolbarProps {
  projectTitle: string;
  sourceLabel: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasLocalDir: boolean;
  supportsFolderIO: boolean;
  selectedNodeId: string | null;
  totalAssetCount: number;
  errorCount: number;
  warningCount: number;
  validationOpen: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenFolder: () => void;
  onSaveFolder: () => void;
  onImportPackage: (file: File) => void;
  onExportZip: () => void;
  onExportJson: () => void;
  onLoadDemo: () => void;
  onOpenAssetLibrary: () => void;
  onAddNode: (kind: "scene" | "branch" | "condition" | "game_over" | "ending") => void;
  onAutoLayout: () => void;
  onToggleValidation: () => void;
  onPlayFromStart: () => void;
  onPlayFromSelected: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  projectTitle,
  sourceLabel,
  dirty,
  canUndo,
  canRedo,
  hasLocalDir,
  supportsFolderIO,
  selectedNodeId,
  totalAssetCount,
  errorCount,
  warningCount,
  validationOpen,
  onUndo,
  onRedo,
  onOpenFolder,
  onSaveFolder,
  onImportPackage,
  onExportZip,
  onExportJson,
  onLoadDemo,
  onOpenAssetLibrary,
  onAddNode,
  onAutoLayout,
  onToggleValidation,
  onPlayFromStart,
  onPlayFromSelected
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="ed-toolbar">
      <div className="ed-toolbar-group">
        <div className="ed-brand">
          <span className="ed-brand-mark">BC</span>
          <div>
            <div className="ed-brand-title">
              {projectTitle}
              {dirty && <span className="ed-dirty-dot" title="저장되지 않은 변경" />}
            </div>
            <div className="ed-brand-sub">{sourceLabel}</div>
          </div>
        </div>
      </div>

      <div className="ed-toolbar-group">
        {supportsFolderIO && (
          <>
            <button type="button" className="ed-btn" onClick={onOpenFolder} title="로컬 프로젝트 폴더 열기 (Git 친화)">
              <FolderOpen size={14} /> 폴더 열기
            </button>
            {hasLocalDir && (
              <button type="button" className="ed-btn ed-btn-primary" onClick={onSaveFolder} title="로컬 폴더에 직접 저장">
                <Save size={14} /> 저장
              </button>
            )}
          </>
        )}
        <button
          type="button"
          className="ed-btn"
          onClick={() => fileInputRef.current?.click()}
          title=".zip 프로젝트 패키지 또는 .branchcut.json 번들 불러오기"
        >
          <Upload size={14} /> 불러오기
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,.json"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportPackage(f);
            e.target.value = "";
          }}
        />
        <button type="button" className="ed-btn" onClick={onExportZip} title="에셋 포함 .zip 프로젝트 패키지 내보내기">
          <Archive size={14} /> ZIP
        </button>
        <button type="button" className="ed-btn" onClick={onExportJson} title="경량 JSON 번들 내보내기">
          <Download size={14} /> JSON
        </button>
        <button type="button" className="ed-btn" onClick={onLoadDemo} title="내장 3분 샘플로 초기화">
          <RotateCcw size={14} /> 샘플
        </button>
      </div>

      <div className="ed-toolbar-group">
        <button
          type="button"
          className="ed-btn ed-btn-assets"
          onClick={onOpenAssetLibrary}
          title="캐릭터 · 배경 · 컷신 CG · 오디오 통합 라이브러리"
        >
          <FolderKanban size={14} /> 에셋 라이브러리 ({totalAssetCount})
        </button>
        <span className="ed-divider" />
        <button type="button" className="ed-btn ed-btn-icon" disabled={!canUndo} onClick={onUndo} title="실행 취소 (Ctrl+Z)">
          <Undo2 size={14} />
        </button>
        <button type="button" className="ed-btn ed-btn-icon" disabled={!canRedo} onClick={onRedo} title="다시 실행 (Ctrl+Shift+Z)">
          <Redo2 size={14} />
        </button>
        <span className="ed-divider" />
        <button type="button" className="ed-btn ed-btn-scene" onClick={() => onAddNode("scene")}>
          <Plus size={13} /> Scene
        </button>
        <button type="button" className="ed-btn ed-btn-branch" onClick={() => onAddNode("branch")}>
          <Plus size={13} /> Branch
        </button>
        <button type="button" className="ed-btn ed-btn-condition" onClick={() => onAddNode("condition")}>
          <Plus size={13} /> Condition
        </button>
        <button type="button" className="ed-btn ed-btn-gameover" onClick={() => onAddNode("game_over")}>
          <Plus size={13} /> Trap
        </button>
        <button type="button" className="ed-btn ed-btn-ending" onClick={() => onAddNode("ending")}>
          <Plus size={13} /> Ending
        </button>
        <button type="button" className="ed-btn" onClick={onAutoLayout} title="순서도 자동 정렬">
          <LayoutGrid size={14} /> 정렬
        </button>
      </div>

      <div className="ed-toolbar-group ed-toolbar-right">
        <button
          type="button"
          className={`ed-btn ${
            errorCount > 0
              ? "ed-btn-err"
              : warningCount > 0
              ? "ed-btn-warn"
              : "ed-btn-ok"
          } ${validationOpen ? "ed-btn-active" : ""}`}
          onClick={onToggleValidation}
        >
          {errorCount > 0 ? (
            <AlertCircle size={14} />
          ) : warningCount > 0 ? (
            <AlertTriangle size={14} />
          ) : (
            <CheckCircle2 size={14} />
          )}
          <span>
            검증 {errorCount > 0 ? `오류 ${errorCount}` : warningCount > 0 ? `경고 ${warningCount}` : "정상"}
          </span>
        </button>

        <button
          type="button"
          className="ed-btn ed-btn-play"
          onClick={onPlayFromStart}
          title="처음부터 플레이 테스트"
        >
          <Play size={14} /> 처음부터
        </button>
        <button
          type="button"
          className="ed-btn ed-btn-play-node"
          disabled={!selectedNodeId}
          onClick={onPlayFromSelected}
          title="선택한 노드부터 즉시 테스트"
        >
          <PlayCircle size={14} /> 선택 노드부터
        </button>
      </div>
    </header>
  );
};
