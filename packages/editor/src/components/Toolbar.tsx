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
  Archive,
  Layers,
  Rocket,
  Settings
} from "lucide-react";

export interface ToolbarProps {
  english?: boolean;
  projectTitle: string;
  sourceLabel: string;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canSaveDirect: boolean;
  workspaceProjectCount: number;
  supportsFolderIO: boolean;
  selectedNodeId: string | null;
  totalAssetCount: number;
  errorCount: number;
  warningCount: number;
  validationOpen: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenProjects: () => void;
  onOpenProjectSettings: () => void;
  onOpenExportModal: () => void;
  onOpenFolder: () => void;
  onSaveDirect: () => void;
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

type FlowToolbarProps = Pick<ToolbarProps,
  "english" | "canUndo" | "canRedo" | "totalAssetCount" | "onUndo" | "onRedo" |
  "onOpenAssetLibrary" | "onAddNode" | "onAutoLayout"
>;

type ProjectToolbarProps = Omit<ToolbarProps, Exclude<keyof FlowToolbarProps, "english">>;

export const Toolbar: React.FC<ProjectToolbarProps> = ({
  english = false,
  projectTitle,
  sourceLabel,
  dirty,
  canSaveDirect,
  workspaceProjectCount,
  supportsFolderIO,
  selectedNodeId,
  errorCount,
  warningCount,
  validationOpen,
  onOpenProjects,
  onOpenProjectSettings,
  onOpenExportModal,
  onOpenFolder,
  onSaveDirect,
  onImportPackage,
  onExportZip,
  onExportJson,
  onLoadDemo,
  onToggleValidation,
  onPlayFromStart,
  onPlayFromSelected
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="ed-header-row ed-toolbar" aria-label={english ? "Project actions" : "프로젝트 작업"}>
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
        <button
          type="button"
          className="ed-btn ed-btn-projects"
          onClick={onOpenProjects}
          title="branchcut/projects/ 멀티 게임 프로젝트 관리 및 전환"
        >
          <Layers size={14} /> {english ? "Projects" : "프로젝트"}{workspaceProjectCount > 0 ? ` (${workspaceProjectCount})` : ""}
        </button>
        <button type="button" className="ed-btn" aria-haspopup="dialog" onClick={onOpenProjectSettings}>
          <Settings size={14} aria-hidden="true" /> {english ? "Project Settings" : "프로젝트 설정"}
        </button>
        {canSaveDirect && (
          <button
            type="button"
            className="ed-btn ed-btn-primary"
            onClick={onSaveDirect}
            title="현재 게임 폴더에 직접 저장"
          >
            <Save size={14} /> {english ? "Save" : "저장"}
          </button>
        )}
        <button
          type="button"
          className="ed-btn ed-btn-export"
          onClick={onOpenExportModal}
          title="불필요한 파일을 제거한 클린 게임 배포판 내보내기 (Web / Godot 4)"
        >
          <Rocket size={14} /> {english ? "Export Game" : "게임 내보내기"}
        </button>
        <span className="ed-divider" />
        {supportsFolderIO && (
          <button type="button" className="ed-btn" onClick={onOpenFolder} title="외부 로컬 프로젝트 폴더 열기">
            <FolderOpen size={14} /> {english ? "Open Folder" : "외부 폴더"}
          </button>
        )}
        <button
          type="button"
          className="ed-btn"
          onClick={() => fileInputRef.current?.click()}
          title=".zip 프로젝트 패키지 또는 .branchcut.json 번들 불러오기"
        >
          <Upload size={14} /> {english ? "Import" : "불러오기"}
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
        <button type="button" className="ed-btn" onClick={onExportZip} title="편집용 프로젝트 .zip 백업">
          <Archive size={14} /> ZIP
        </button>
        <button type="button" className="ed-btn" onClick={onExportJson} title="포터블 JSON 번들 백업">
          <Download size={14} /> JSON
        </button>
        <button type="button" className="ed-btn" onClick={onLoadDemo} title="내장 3분 샘플로 전환">
          <RotateCcw size={14} /> {english ? "Sample" : "샘플"}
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
            {english ? "Validate" : "검증"} {errorCount > 0 ? `${english ? "Errors" : "오류"} ${errorCount}` : warningCount > 0 ? `${english ? "Warnings" : "경고"} ${warningCount}` : english ? "OK" : "정상"}
          </span>
        </button>

        <button
          type="button"
          className="ed-btn ed-btn-play"
          onClick={onPlayFromStart}
          title="처음부터 플레이 테스트"
        >
          <Play size={14} /> {english ? "From Start" : "처음부터"}
        </button>
        <button
          type="button"
          className="ed-btn ed-btn-play-node"
          disabled={!selectedNodeId}
          onClick={onPlayFromSelected}
          title="선택한 노드부터 즉시 테스트"
        >
          <PlayCircle size={14} /> {english ? "From Selected Node" : "선택 노드부터"}
        </button>
      </div>
    </header>
  );
};

export const FlowToolbar: React.FC<FlowToolbarProps> = ({
  english = false, canUndo, canRedo, totalAssetCount, onUndo, onRedo,
  onOpenAssetLibrary, onAddNode, onAutoLayout
}) => (
  <div className="ed-header-row ed-view-toolbar" role="group" aria-label={english ? "Game Flow tools" : "게임 구성 도구"}>
      <div className="ed-toolbar-group">
        <button
          type="button"
          className="ed-btn ed-btn-assets"
          onClick={onOpenAssetLibrary}
          title="캐릭터 · 배경 · 컷신 CG · 오디오 통합 라이브러리"
        >
          <FolderKanban size={14} /> {english ? "Asset Library" : "에셋 라이브러리"} ({totalAssetCount})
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
          <LayoutGrid size={14} /> {english ? "Arrange" : "정렬"}
        </button>

      </div>

  </div>
);
