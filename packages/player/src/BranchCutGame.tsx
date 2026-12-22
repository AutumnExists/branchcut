import React, { useEffect, useMemo, useState } from "react";
import {
  getAvailableLocales,
  getDefaultLocale,
  getImageAssetPath,
  getLocaleDisplayName,
  resolveLocalizedBundle,
  resumeFromRun,
  type RunSession,
  type SaveStorageAdapter,
  type StoryBundle
} from "@branchcut/core";
import { Globe, Lock, RotateCcw, X } from "lucide-react";
import type { AssetUrlResolver } from "./audio.js";
import { BranchCutPlayer } from "./BranchCutPlayer.js";
import { FlowchartModal } from "./FlowchartModal.js";
import { getPlayerCopy } from "./i18n.js";

export interface BranchCutGameProps {
  bundle: StoryBundle;
  storage: SaveStorageAdapter;
  resolveAssetUrl?: AssetUrlResolver;
  /** Disable the typewriter (tests). */
  instantText?: boolean;
  locale?: string;
  onLocaleChange?: (locale: string) => void;
  /** Persist chosen language in localStorage (set false in editor preview). */
  persistLocale?: boolean;
}

type Launch =
  | { kind: "new" }
  | { kind: "continue"; run: RunSession }
  | { kind: "jump"; nodeId: string }
  | { kind: "replay"; nodeId: string; storage: SaveStorageAdapter };

const identityUrl: AssetUrlResolver = (p) => p;

/** Meta is saved as usual; the run is not while it is still on the replayed ending, so Continue survives. */
function replayStorage(storage: SaveStorageAdapter, endingNodeId: string): SaveStorageAdapter {
  return {
    loadMeta: (id) => storage.loadMeta(id),
    saveMeta: (meta) => storage.saveMeta(meta),
    commitMetaAtomic: (meta) => storage.commitMetaAtomic(meta),
    loadRun: (id) => storage.loadRun(id),
    saveRun: (id, run) => {
      if (run.currentNodeId !== endingNodeId) storage.saveRun(id, run);
    },
    clearRun: (id) => storage.clearRun(id),
    clearAll: (id) => storage.clearAll(id)
  };
}

/**
 * A released game: title screen (title art, New Game / Continue / Extra) in front of the player.
 * Continue resumes at the last branch point of the saved run; Extra is the branch map, from which
 * visited branches restart and seen story endings replay.
 */
export const BranchCutGame: React.FC<BranchCutGameProps> = ({
  bundle,
  storage,
  resolveAssetUrl = identityUrl,
  instantText = false,
  locale,
  onLocaleChange,
  persistLocale = true
}) => {
  const projectId = bundle.project.id;
  const availableLocales = useMemo(() => getAvailableLocales(bundle), [bundle]);
  const defaultLocale = getDefaultLocale(bundle);
  const [internalLocale, setInternalLocale] = useState<string>(() => {
    if (persistLocale) {
      try {
        const saved = window.localStorage?.getItem(`bc_locale_${projectId}`);
        if (saved && availableLocales.includes(saved)) return saved;
      } catch {
        // ignore storage access errors
      }
    }
    return defaultLocale;
  });
  useEffect(() => {
    if (!persistLocale) {
      setInternalLocale(defaultLocale);
    } else if (!availableLocales.includes(internalLocale)) {
      setInternalLocale(defaultLocale);
    }
  }, [persistLocale, availableLocales, internalLocale, defaultLocale]);
  const activeLocale =
    locale && availableLocales.includes(locale) ? locale : internalLocale;
  const handleLocaleChange = (nextLocale: string) => {
    if (!availableLocales.includes(nextLocale)) return;
    setInternalLocale(nextLocale);
    if (persistLocale) {
      try {
        window.localStorage?.setItem(`bc_locale_${projectId}`, nextLocale);
      } catch {
        // ignore storage access errors
      }
    }
    onLocaleChange?.(nextLocale);
  };
  const localizedBundle = useMemo(
    () => resolveLocalizedBundle(bundle, activeLocale),
    [bundle, activeLocale]
  );
  const copy = getPlayerCopy(activeLocale);
  const [launch, setLaunch] = useState<Launch | null>(null);
  const [session, setSession] = useState(0);
  const [extraOpen, setExtraOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [, setResetCount] = useState(0);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen]);

  if (launch) {
    return (
      <BranchCutPlayer
        key={session}
        bundle={bundle}
        storage={launch.kind === "replay" ? launch.storage : storage}
        resolveAssetUrl={resolveAssetUrl}
        instantText={instantText}
        locale={activeLocale}
        onLocaleChange={handleLocaleChange}
        resumeRun={launch.kind === "continue" ? launch.run : undefined}
        initialNodeId={launch.kind === "jump" || launch.kind === "replay" ? launch.nodeId : undefined}
        onClose={() => setLaunch(null)}
      />
    );
  }

  // Read storage on every title render: the player may have just written to it.
  const meta = storage.loadMeta(projectId);
  const savedRun = storage.loadRun(projectId);
  const canContinue = savedRun !== null && resumeFromRun(bundle, meta, savedRun) !== null;
  const extraUnlocked = Boolean(meta?.unlockedFlowchart);
  const showExtra = bundle.project.titleScreen?.showExtra ?? true;
  const showSettings = bundle.project.titleScreen?.showSettings ?? availableLocales.length > 1;
  const imageId = bundle.project.titleScreen?.image;
  const imagePath = imageId ? getImageAssetPath(bundle.project.assets.cutscenes[imageId]) : null;

  const start = (next: Launch) => {
    // Any new run replaces the saved one, so Continue would be lost.
    if (
      next.kind !== "continue" &&
      next.kind !== "replay" &&
      canContinue &&
      !window.confirm(copy.confirmNewRunOverContinue)
    ) {
      return;
    }
    setExtraOpen(false);
    setSettingsOpen(false);
    setSession((k) => k + 1);
    setLaunch(next);
  };

  return (
    <div className="bc-title-screen" translate="no">
      <div className="bc-title-stage">
        {imagePath && (
          <img className="bc-title-art" src={resolveAssetUrl(imagePath)} alt="" draggable={false} />
        )}
        <div className="bc-title-shade" />
        {/* With title art the logo is in the picture; the name stays for screen readers. */}
        <h1 className={imagePath ? "bc-title-name bc-sr-only" : "bc-title-name"}>
          {localizedBundle.project.title}
        </h1>
        <nav className="bc-title-menu" aria-label={copy.titleMenuAria}>
          <button type="button" className="bc-title-item" onClick={() => start({ kind: "new" })}>
            New Game
          </button>
          <button
            type="button"
            className="bc-title-item"
            disabled={!canContinue}
            onClick={() => savedRun && start({ kind: "continue", run: savedRun })}
          >
            Continue
          </button>
          {showExtra && (
            <button
              type="button"
              className="bc-title-item"
              disabled={!extraUnlocked}
              onClick={() => setExtraOpen(true)}
            >
              {!extraUnlocked && <Lock size={14} aria-hidden="true" />}
              Extra
              {!extraUnlocked && <span className="bc-title-item-hint">{copy.unlockAfterFirstEnding}</span>}
            </button>
          )}
          {showSettings && (
            <button
              type="button"
              className="bc-title-item"
              onClick={() => setSettingsOpen(true)}
            >
              Settings
            </button>
          )}
        </nav>
        {meta && (
          <button
            type="button"
            className="bc-title-reset"
            onClick={() => {
              if (window.confirm(copy.confirmResetAll)) {
                storage.clearAll(projectId);
                setResetCount((n) => n + 1);
              }
            }}
          >
            <RotateCcw size={12} aria-hidden="true" /> {copy.resetRecords}
          </button>
        )}
      </div>

      {showExtra && extraOpen && meta && (
        <FlowchartModal
          bundle={localizedBundle}
          meta={meta}
          currentNodeId=""
          onJumpToNode={(nodeId) => {
            const node = bundle.graph.nodes.find((n) => n.id === nodeId);
            if (nodeId === bundle.graph.startNodeId) start({ kind: "new" });
            else if (node?.type === "ending") {
              start({ kind: "replay", nodeId, storage: replayStorage(storage, nodeId) });
            }
            else start({ kind: "jump", nodeId });
          }}
          onClose={() => setExtraOpen(false)}
        />
      )}

      {showSettings && settingsOpen && (
        <div
          className="bc-settings-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={copy.settingsTitle}
          onClick={() => setSettingsOpen(false)}
        >
          <div className="bc-settings-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bc-settings-header">
              <h2 className="bc-settings-title">{copy.settingsTitle}</h2>
              <button
                type="button"
                className="bc-icon-btn"
                onClick={() => setSettingsOpen(false)}
                aria-label={copy.closeAria}
              >
                <X size={18} />
              </button>
            </div>
            <div className="bc-settings-body">
              <label className="bc-settings-row">
                <span className="bc-settings-label">
                  <Globe size={16} aria-hidden="true" />
                  <span>{copy.settingsLanguageLabel}</span>
                </span>
                <select
                  className="bc-settings-select"
                  aria-label={copy.languageAria}
                  value={activeLocale}
                  onChange={(e) => handleLocaleChange(e.target.value)}
                >
                  {availableLocales.map((code) => (
                    <option key={code} value={code}>
                      {getLocaleDisplayName(code)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="bc-settings-footer">
              <button
                type="button"
                className="bc-btn bc-btn-secondary"
                onClick={() => setSettingsOpen(false)}
              >
                {copy.settingsClose}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
