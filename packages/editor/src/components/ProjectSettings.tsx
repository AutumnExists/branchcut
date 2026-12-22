import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  COMMON_LOCALES,
  MemoryStorageAdapter,
  getAvailableLocales,
  getDefaultLocale,
  getLocaleDisplayName,
  type ProjectConfig,
  type StoryBundle
} from "@branchcut/core";
import { BranchCutGame } from "@branchcut/player";
import { ArrowLeft, Play, Settings, X } from "lucide-react";
import { getImagePickerOptions, VisualAssetPicker } from "./VisualAssetPicker.js";

interface ProjectSettingsFieldsProps {
  bundle: StoryBundle;
  english?: boolean;
  resolveAssetUrl: (path: string) => string;
  onUpdateBundle: (updater: (previous: StoryBundle) => StoryBundle) => void;
}

export const ProjectSettingsFields: React.FC<ProjectSettingsFieldsProps> = ({
  bundle,
  english: englishProp,
  resolveAssetUrl,
  onUpdateBundle
}) => {
  const { project } = bundle;
  const english = englishProp ?? project.locale.toLowerCase().startsWith("en");
  const availableLocales = useMemo(() => getAvailableLocales(bundle), [bundle]);
  const defaultLocale = getDefaultLocale(bundle);
  const isPresetLocale = COMMON_LOCALES.some((l) => l.code === project.locale);
  const [customLocaleMode, setCustomLocaleMode] = useState(!isPresetLocale);
  const cutscenes = project.assets.cutscenes;
  const cgOptions = useMemo(
    () => getImagePickerOptions(cutscenes, resolveAssetUrl),
    [cutscenes, resolveAssetUrl]
  );

  const updateProject = (update: (previous: ProjectConfig) => ProjectConfig) => {
    onUpdateBundle((previous) => ({ ...previous, project: update(previous.project) }));
  };

  return (
    <>
      <label className="ed-field">
        <span>{english ? "Project title" : "프로젝트 제목"}</span>
        <input
          type="text"
          value={project.title}
          onChange={(event) => {
            const title = event.currentTarget.value;
            updateProject((previous) => ({ ...previous, title }));
          }}
        />
      </label>
      <label className="ed-field">
        <span>{english ? "Project ID" : "프로젝트 ID"}</span>
        <input
          type="text"
          value={project.id}
          onChange={(event) => {
            const id = event.currentTarget.value;
            updateProject((previous) => ({ ...previous, id }));
          }}
        />
      </label>
      <label className="ed-field">
        <span>{english ? "Authoring Language (Base)" : "원문 편집 언어 (노드·대사 기준)"}</span>
        <select
          value={customLocaleMode || !isPresetLocale ? "__custom__" : project.locale}
          onChange={(event) => {
            const val = event.currentTarget.value;
            if (val === "__custom__") {
              setCustomLocaleMode(true);
            } else {
              setCustomLocaleMode(false);
              updateProject((previous) => ({ ...previous, locale: val }));
            }
          }}
        >
          {COMMON_LOCALES.map((loc) => (
            <option key={loc.code} value={loc.code}>
              {loc.label}
            </option>
          ))}
          <option value="__custom__">{english ? "Custom locale code..." : "직접 입력..."}</option>
        </select>
        {(customLocaleMode || !isPresetLocale) && (
          <input
            type="text"
            value={project.locale}
            aria-label={english ? "Base locale code" : "기본 로케일 코드"}
            onChange={(event) => {
              const locale = event.currentTarget.value;
              updateProject((previous) => ({ ...previous, locale }));
            }}
          />
        )}
        <p className="ed-help-text">
          {english
            ? "Nodes, chapters, and dialogue in the editor always display and edit this base language. Add extra languages in the Localization tab."
            : "에디터의 노드·챕터·대사는 항상 이 원문 언어로 편집합니다. 추가 언어 번역은 '다국어' 탭에서 작업하세요."}
        </p>
      </label>
      {availableLocales.length > 1 && (
        <label className="ed-field">
          <span>{english ? "Default Game Language" : "기본 시작 언어 (Default Language)"}</span>
          <select
            value={defaultLocale}
            onChange={(event) => {
              const next = event.currentTarget.value;
              updateProject((previous) => {
                const nextProject = { ...previous };
                if (next === previous.locale) {
                  delete nextProject.defaultLocale;
                } else {
                  nextProject.defaultLocale = next;
                }
                return nextProject;
              });
            }}
          >
            {availableLocales.map((code) => (
              <option key={code} value={code}>
                {getLocaleDisplayName(code)}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="ed-field">
        <span>{english ? "Title artwork (CG)" : "타이틀 그림 (CG)"}</span>
        <VisualAssetPicker
          value={project.titleScreen?.image ?? ""}
          options={cgOptions}
          emptyOptionLabel={english ? "None (text title only)" : "없음 (제목 글자만 표시)"}
          onSelect={(id) =>
            updateProject((previous) => {
              const titleScreen = { ...previous.titleScreen, image: id || undefined };
              return {
                ...previous,
                titleScreen:
                  titleScreen.image ||
                  titleScreen.showExtra !== undefined ||
                  titleScreen.showSettings !== undefined
                    ? titleScreen
                    : undefined
              };
            })
          }
        />
      </div>
      <label className="ed-check">
        <input
          type="checkbox"
          checked={project.titleScreen?.showExtra ?? true}
          onChange={(event) => {
            const showExtra = event.currentTarget.checked;
            updateProject((previous) => ({
              ...previous,
              titleScreen: { ...previous.titleScreen, showExtra }
            }));
          }}
        />
        <span>{english ? "Show Extra on the title screen" : "타이틀 화면에 Extra 표시"}</span>
      </label>
      <label className="ed-check">
        <input
          type="checkbox"
          checked={project.titleScreen?.showSettings ?? availableLocales.length > 1}
          onChange={(event) => {
            const showSettings = event.currentTarget.checked;
            updateProject((previous) => ({
              ...previous,
              titleScreen: { ...previous.titleScreen, showSettings }
            }));
          }}
        />
        <span>{english ? "Show Settings on the title screen" : "타이틀 화면에 Settings 표시"}</span>
      </label>
      <label className="ed-check">
        <input
          type="checkbox"
          checked={project.rewind.allowGameOverRetry}
          onChange={(event) => {
            const allowGameOverRetry = event.currentTarget.checked;
            updateProject((previous) => ({
              ...previous,
              rewind: { ...previous.rewind, allowGameOverRetry }
            }));
          }}
        />
        <span>{english ? "Allow retry from the last branch after game over" : "게임오버 시 직전 분기점 즉시 회귀 허용"}</span>
      </label>
      <label className="ed-check">
        <input
          type="checkbox"
          checked={project.rewind.unlockFlowchartOnFirstEnding}
          onChange={(event) => {
            const unlockFlowchartOnFirstEnding = event.currentTarget.checked;
            updateProject((previous) => ({
              ...previous,
              rewind: { ...previous.rewind, unlockFlowchartOnFirstEnding }
            }));
          }}
        />
        <span>{english ? "Unlock the in-game flowchart after the first story ending" : "첫 스토리 엔딩 달성 시 인게임 분기 지도 해금"}</span>
      </label>
    </>
  );
};

export const ProjectSettingsDialog: React.FC<ProjectSettingsFieldsProps & { onClose: () => void }> = ({
  onClose,
  ...fields
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const [previewStorage, setPreviewStorage] = useState<MemoryStorageAdapter | null>(null);
  const titleId = useId();
  const english = fields.english ?? fields.bundle.project.locale.toLowerCase().startsWith("en");
  const settingsLabel = english ? "Project Settings" : "프로젝트 설정";
  const previewLabel = english ? "Title Screen Preview" : "타이틀 미리보기";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      className={`ed-modal ed-project-settings-dialog${previewStorage ? " ed-title-preview-dialog" : ""}`}
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (!previewStorage) return;
        event.preventDefault();
        setPreviewStorage(null);
        previewButtonRef.current?.focus();
      }}
    >
      <header className="ed-modal-header">
        <div className="ed-modal-title">
          {previewStorage ? <Play size={18} aria-hidden="true" /> : <Settings size={18} aria-hidden="true" />}
          <h2 id={titleId}>{previewStorage ? previewLabel : settingsLabel}</h2>
        </div>
        <div className="ed-footer-actions">
          <button
            type="button"
            className="ed-btn"
            ref={previewButtonRef}
            onClick={() => setPreviewStorage(previewStorage ? null : new MemoryStorageAdapter())}
          >
            {previewStorage ? <ArrowLeft size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {previewStorage ? (english ? "Back to settings" : "설정으로 돌아가기") : previewLabel}
          </button>
          <button
            type="button"
            className="ed-btn ed-btn-icon"
            aria-label={english ? "Close project settings" : "프로젝트 설정 닫기"}
            onClick={() => dialogRef.current?.close()}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </header>
      {previewStorage ? (
        <div className="ed-title-preview-viewport">
          <BranchCutGame
            bundle={fields.bundle}
            resolveAssetUrl={fields.resolveAssetUrl}
            storage={previewStorage}
            persistLocale={false}
          />
        </div>
      ) : (
        <div className="ed-modal-body">
          <ProjectSettingsFields {...fields} />
        </div>
      )}
    </dialog>
  );
};
