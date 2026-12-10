import React, { useState } from "react";
import { FolderGit2, FolderPlus, Layers, RotateCcw, X, Check, Trash2 } from "lucide-react";
import type { WorkspaceProjectItem } from "../workspaceApi.js";

export interface ProjectsModalProps {
  workspaceAvailable: boolean;
  projectsRoot?: string;
  projects: WorkspaceProjectItem[];
  activeWorkspaceProjectId: string | null;
  onSelectProject: (projectId: string) => Promise<void>;
  onCreateProject: (id: string, title: string) => Promise<void>;
  onCopyProject: (sourceId: string, id: string) => Promise<void>;
  /** Moves the project to `projects/.trash/`; resolves to where it went. */
  onDeleteProject: (projectId: string) => Promise<string>;
  onLoadDemo: () => void;
  onClose: () => void;
}

export const ProjectsModal: React.FC<ProjectsModalProps> = ({
  workspaceAvailable,
  projectsRoot,
  projects,
  activeWorkspaceProjectId,
  onSelectProject,
  onCreateProject,
  onCopyProject,
  onDeleteProject,
  onLoadDemo,
  onClose
}) => {
  const [newTitle, setNewTitle] = useState("");
  const [newId, setNewId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleDelete = async (p: WorkspaceProjectItem) => {
    if (
      !window.confirm(
        `'${p.title}' 프로젝트(projects/${p.id}/)를 삭제할까요?\n\n` +
          "폴더는 바로 지워지지 않고 projects/.trash/ 로 옮겨집니다. 필요하면 거기서 다시 꺼낼 수 있습니다."
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const trashedTo = await onDeleteProject(p.id);
      setNotice(`'${p.title}'을(를) 삭제했습니다. 보관 위치: ${trashedTo}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() && !newId.trim()) {
      setError("게임 제목 또는 폴더 ID를 입력하세요.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreateProject(newId.trim() || newTitle.trim(), newTitle.trim() || newId.trim());
      setNewTitle("");
      setNewId("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div
        className="ed-modal ed-modal-md"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="게임 프로젝트 관리"
      >
        <div className="ed-modal-header">
          <div className="ed-modal-title">
            <Layers size={18} />
            <div>
              <h2>게임 프로젝트 관리 (Workspace)</h2>
              <p>
                각 게임은 <code>branchcut/projects/&lt;id&gt;/</code> 아래에 완전히
                독립된 폴더로 저장되며, <code>.gitignore</code>로 공개 프레임워크와
                자동 분리됩니다.
              </p>
            </div>
          </div>
          <button type="button" className="ed-btn ed-btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="ed-modal-body">
          {!workspaceAvailable ? (
            <div className="ed-callout ed-callout-warn">
              현재 정적 브라우저 모드입니다. <code>branchcut/projects/</code> 자동 관리는{" "}
              <code>npm run dev</code> (또는 <code>npm run preview</code>) 환경에서
              활성화됩니다.
            </div>
          ) : (
            <>
              {projectsRoot && (
                <div className="ed-path-pill">
                  <FolderGit2 size={13} />
                  <span>{projectsRoot}</span>
                </div>
              )}

              {notice && <div className="ed-callout ed-callout-warn">{notice}</div>}

              <div className="ed-project-list">
                {projects.length === 0 ? (
                  <div className="ed-empty-box">
                    아직 생성된 게임 프로젝트가 없습니다. 아래에서 새 게임을 만들어 보세요.
                  </div>
                ) : (
                  projects.map((p) => {
                    const isActive = p.id === activeWorkspaceProjectId;
                    return (
                      <div
                        key={p.id}
                        className={`ed-project-card ${isActive ? "ed-project-active" : ""}`}
                      >
                        <div className="ed-project-meta">
                          <div className="ed-project-name">
                            <strong>{p.title}</strong>
                            <code>projects/{p.id}/</code>
                            {isActive && (
                              <span className="ed-badge-ok">
                                <Check size={11} /> 현재 작업 중
                              </span>
                            )}
                          </div>
                          <div className="ed-project-stats">
                            노드 {p.nodeCount} · 씬 {p.sceneCount} · 엔딩 {p.endingCount} ·
                            함정 {p.gameOverCount} · 에셋 파일 {p.assetFileCount}
                          </div>
                        </div>
                        <button
                          type="button"
                          className={`ed-btn ${isActive ? "" : "ed-btn-primary"}`}
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(null);
                            try {
                              await onSelectProject(p.id);
                              onClose();
                            } catch (err) {
                              setError(err instanceof Error ? err.message : String(err));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {isActive ? "다시 불러오기" : "열기"}
                        </button>
                        <button type="button" className="ed-btn" disabled={busy} onClick={async () => { const id = window.prompt("복사할 프로젝트의 새 폴더 ID", `${p.id}-copy`); if (!id?.trim()) return; setBusy(true); setError(null); try { await onCopyProject(p.id, id.trim()); onClose(); } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setBusy(false); } }}>전체 복사</button>
                        <button
                          type="button"
                          className="ed-btn ed-btn-gameover"
                          disabled={busy || isActive}
                          title={
                            isActive
                              ? "지금 열려 있는 프로젝트는 삭제할 수 없습니다. 다른 프로젝트를 연 뒤 삭제하세요."
                              : "프로젝트 삭제 (projects/.trash/로 이동)"
                          }
                          aria-label={`${p.title} 삭제`}
                          onClick={() => handleDelete(p)}
                        >
                          <Trash2 size={13} /> 삭제
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              <form className="ed-new-project-form" onSubmit={handleCreate}>
                <div className="ed-section-label">
                  <FolderPlus size={14} /> 새 독립 게임 프로젝트 만들기
                </div>
                <div className="ed-form-row">
                  <input
                    type="text"
                    placeholder="게임 제목 (예: 미스터리 아파트)"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="폴더 ID (영문 소문자, 예: mystery-apt)"
                    value={newId}
                    onChange={(e) => setNewId(e.target.value)}
                  />
                  <button type="submit" className="ed-btn ed-btn-primary" disabled={busy}>
                    생성 & 열기
                  </button>
                </div>
                {error && <div className="ed-callout ed-callout-err">{error}</div>}
              </form>
            </>
          )}
        </div>

        <div className="ed-modal-footer">
          <button
            type="button"
            className="ed-btn"
            onClick={() => {
              onLoadDemo();
              onClose();
            }}
          >
            <RotateCcw size={13} /> 내장 샘플(demo-escape) 열기
          </button>
          <button type="button" className="ed-btn" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
