import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BrowserStorageAdapter,
  CHARACTER_GROUP_LAYOUT,
  createInitialState,
  evaluateBranchChoices,
  getAvailableLocales,
  getCurrentBeat,
  getDefaultLocale,
  getImageAssetPath,
  getLocaleDisplayName,
  layoutStageCharacters,
  resolveCharacterExpressionPath,
  resolveLocalizedBundle,
  resumeFromRun,
  step,
  type EngineCommand,
  type EngineState,
  type GraphNode,
  type RunSession,
  type RuntimeEvent,
  type SaveStorageAdapter,
  type StoryBundle,
  type TransitionType
} from "@branchcut/core";
import {
  GitBranch,
  Volume2,
  VolumeX,
  RotateCcw,
  Lock,
  Check,
  Skull,
  Sparkles,
  X,
  ChevronRight,
  SlidersHorizontal,
  Globe
} from "lucide-react";
import { StoryAudioEngine, type AssetUrlResolver } from "./audio.js";
import { AssetPreloader } from "./preloader.js";
import { AssetVisual } from "./AssetVisual.js";
import { FlowchartModal } from "./FlowchartModal.js";
import { characterTransform } from "./framing.js";
import { getPlayerCopy } from "./i18n.js";

export interface BranchCutPlayerProps {
  bundle: StoryBundle;
  /** Optional starting node ID (used by Editor "Play from selected node"). */
  initialNodeId?: string;
  /** Bypass flowchart unlock gate when jumping to initialNodeId (Editor preview). */
  ignoreUnlockGate?: boolean;
  /** Continue: start at the last branch point of this saved run (a new game when it has none). */
  resumeRun?: RunSession | null;
  /** Maps project-relative asset paths (e.g. "assets/bg/a.png") to loadable URLs. */
  resolveAssetUrl?: AssetUrlResolver;
  /** Persistence adapter for MetaSave and RunSession. Defaults to BrowserStorageAdapter. */
  storage?: SaveStorageAdapter;
  /** Disable typewriter animation (useful for fast testing or accessibility). */
  instantText?: boolean;
  /** Controlled active locale code. */
  locale?: string;
  /** Callback when the user switches language inside the player. */
  onLocaleChange?: (locale: string) => void;
  /** Show live hidden-parameter Debug HUD (default false for game builds; true in Editor preview). */
  showDebugHud?: boolean;
  /** Optional close button handler when embedded inside Editor modal. */
  onClose?: () => void;
  /**
   * Editor preview only (needs showDebugHud): renders extra UI, such as a beat editor,
   * in the debug node panel. When `bundle` changes, the debug step-back history is cleared
   * and the current scene is replayed to the same beat so the stage matches the edit.
   */
  renderNodePanel?: (ctx: NodePanelContext) => React.ReactNode;
  className?: string;
}

export interface NodePanelContext {
  nodeId: string;
  /** Scene being played (the retry variant when one is active), or null outside scenes. */
  sceneRef: string | null;
  beatIndex: number;
}

interface NodeEntry {
  /** State just before the current scene was entered, and the command that entered it. */
  from: EngineState;
  command: EngineCommand;
}

const sceneKey = (s: EngineState) =>
  `${s.run.currentNodeId}|${s.run.activeSceneRefOverride ?? ""}`;

function playingSceneRef(bundle: StoryBundle, s: EngineState): string | null {
  if (s.run.activeSceneRefOverride) return s.run.activeSceneRefOverride;
  const node = bundle.graph.nodes.find((n) => n.id === s.run.currentNodeId);
  return node && "sceneRef" in node ? node.sceneRef : null;
}

const TYPEWRITER_CPS = 48; // characters per second
const DEBUG_HISTORY_LIMIT = 500; // Backspace step-back depth in debug mode

export const BranchCutPlayer: React.FC<BranchCutPlayerProps> = ({
  bundle,
  initialNodeId,
  ignoreUnlockGate = false,
  resumeRun,
  resolveAssetUrl = (p) => p,
  storage,
  instantText = false,
  locale,
  onLocaleChange,
  showDebugHud = false,
  onClose,
  renderNodePanel,
  className = ""
}) => {
  const storageAdapter = useMemo(
    () => storage ?? new BrowserStorageAdapter(),
    [storage]
  );

  const audioRef = useRef<StoryAudioEngine | null>(null);
  const preloaderRef = useRef<AssetPreloader | null>(null);
  const waitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [muted, setMuted] = useState(false);
  const [flowchartOpen, setFlowchartOpen] = useState(false);
  const [debugHudExpanded, setDebugHudExpanded] = useState(showDebugHud);
  const [activeTransition, setActiveTransition] = useState<TransitionType>("none");
  const [revealedChars, setRevealedChars] = useState(0);
  const [flowchartUnlockedBanner, setFlowchartUnlockedBanner] = useState(false);
  const availableLocales = useMemo(() => getAvailableLocales(bundle), [bundle]);
  const defaultLocale = getDefaultLocale(bundle);
  const [internalLocale, setInternalLocale] = useState<string>(() => {
    if (!showDebugHud) {
      try {
        const saved = window.localStorage?.getItem(`bc_locale_${bundle.project.id}`);
        if (saved && availableLocales.includes(saved)) return saved;
      } catch {
        // ignore storage errors
      }
    }
    return defaultLocale;
  });
  useEffect(() => {
    if (!availableLocales.includes(internalLocale)) {
      setInternalLocale(defaultLocale);
    }
  }, [availableLocales, internalLocale, defaultLocale]);
  const activeLocale =
    locale && availableLocales.includes(locale) ? locale : internalLocale;
  const handleLocaleChange = (nextLocale: string) => {
    if (!availableLocales.includes(nextLocale)) return;
    setInternalLocale(nextLocale);
    if (!showDebugHud) {
      try {
        window.localStorage?.setItem(`bc_locale_${bundle.project.id}`, nextLocale);
      } catch {
        // ignore storage errors
      }
    }
    onLocaleChange?.(nextLocale);
  };
  const displayBundle = useMemo(
    () => resolveLocalizedBundle(bundle, activeLocale),
    [bundle, activeLocale]
  );
  const copy = useMemo(() => getPlayerCopy(activeLocale), [activeLocale]);

  const entryRef = useRef<NodeEntry | null>(null);

  // Initialize state from persisted MetaSave and start immediately
  const [engineState, setEngineState] = useState<EngineState>(() => {
    const savedMeta = storageAdapter.loadMeta(bundle.project.id);
    const base = createInitialState(bundle, savedMeta);
    const startCmd: EngineCommand = initialNodeId
      ? { type: "JUMP_TO_NODE", nodeId: initialNodeId, ignoreUnlockGate }
      : { type: "START" };
    const resumed = resumeRun ? resumeFromRun(bundle, savedMeta, resumeRun) : null;
    entryRef.current = resumed ? null : { from: base, command: startCmd };
    const res = resumed ?? step(bundle, base, startCmd);
    // The opening step's events are not run through handleEvents, so persist its result here.
    if (res.events.some((e) => e.type === "META_SAVE_REQUIRED")) {
      storageAdapter.saveMeta(res.state.meta);
    }
    storageAdapter.saveRun(bundle.project.id, res.state.run);
    return res.state;
  });

  // Setup audio engine & preloader lifecycle
  useEffect(() => {
    const audio = new StoryAudioEngine(resolveAssetUrl);
    const preloader = new AssetPreloader(resolveAssetUrl);
    audioRef.current = audio;
    preloaderRef.current = preloader;
    preloader.preloadAroundNode(bundle, engineState.run.currentNodeId);

    // Sync initial BGM if active
    const initialBgm = engineState.run.stage.bgm;
    if (initialBgm && bundle.project.assets.audio[initialBgm]) {
      audio.playBgm(bundle.project.assets.audio[initialBgm]!);
    }

    return () => {
      if (waitTimerRef.current) clearTimeout(waitTimerRef.current);
      audio.dispose();
      audioRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle, resolveAssetUrl]);

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current) {
      clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
  }, []);

  const handleEvents = useCallback(
    (events: RuntimeEvent[], dispatchFn: (cmd: EngineCommand) => void) => {
      const audio = audioRef.current;
      const assets = bundle.project.assets;

      for (const ev of events) {
        switch (ev.type) {
          case "NODE_ENTERED":
            preloaderRef.current?.preloadAroundNode(bundle, ev.nodeId);
            break;
          case "AUDIO_BGM_PLAY": {
            const entry = assets.audio[ev.assetId];
            if (entry) audio?.playBgm(entry, ev.fadeMs);
            break;
          }
          case "AUDIO_BGM_STOP":
            audio?.stopBgm(ev.fadeMs);
            break;
          case "AUDIO_SFX_PLAY": {
            const entry = assets.audio[ev.assetId];
            if (entry) audio?.playSfx(entry);
            break;
          }
          case "TRANSITION_TRIGGERED":
            setActiveTransition(ev.transition);
            break;
          case "WAIT_REQUESTED":
            clearWaitTimer();
            waitTimerRef.current = setTimeout(() => {
              dispatchFn({ type: "ADVANCE" });
            }, ev.durationMs);
            break;
          case "ENDING_UNLOCKED":
            if (ev.flowchartUnlockedNow) {
              setFlowchartUnlockedBanner(true);
            }
            break;
          case "META_SAVE_REQUIRED":
            storageAdapter.saveMeta(ev.meta);
            break;
        }
      }
    },
    [bundle, clearWaitTimer, storageAdapter]
  );

  const engineStateRef = useRef(engineState);
  engineStateRef.current = engineState;
  // Debug-only undo stack of earlier engine states (Backspace). Debug edits of params are not steps.
  const historyRef = useRef<Array<{ state: EngineState; entry: NodeEntry | null }>>([]);

  const dispatch = useCallback(
    (command: EngineCommand) => {
      clearWaitTimer();
      audioRef.current?.unlock();
      const prev = engineStateRef.current;
      const res = step(bundle, prev, command);
      if (showDebugHud && command.type !== "SET_VARIABLE_DEBUG" && res.state !== prev) {
        historyRef.current.push({ state: prev, entry: entryRef.current });
        if (historyRef.current.length > DEBUG_HISTORY_LIMIT) historyRef.current.shift();
      }
      if (sceneKey(res.state) !== sceneKey(prev)) {
        entryRef.current = { from: prev, command };
      }
      engineStateRef.current = res.state;
      setEngineState(res.state);
      storageAdapter.saveRun(bundle.project.id, res.state.run);
      handleEvents(res.events, dispatch);
    },
    [bundle, clearWaitTimer, handleEvents, storageAdapter, showDebugHud]
  );

  // Jump to a state without running its events; only the BGM is switched to match.
  const restoreState = useCallback(
    (next: EngineState) => {
      clearWaitTimer();
      const leftBgm = engineStateRef.current.run.stage.bgm;
      engineStateRef.current = next;
      setEngineState(next);
      storageAdapter.saveRun(bundle.project.id, next.run);
      const bgm = next.run.stage.bgm;
      if (bgm !== leftBgm) {
        const entry = bgm ? bundle.project.assets.audio[bgm] : undefined;
        if (entry) audioRef.current?.playBgm(entry);
        else audioRef.current?.stopBgm();
      }
    },
    [bundle, clearWaitTimer, copy.flowchartUnlockedToast, storageAdapter]
  );

  const stepBack = useCallback(() => {
    const history = historyRef.current;
    let prev = history.pop();
    // skip wait beats: their auto-advance timer is not re-armed on restore
    while (prev && history.length > 0 && getCurrentBeat(bundle, prev.state)?.type === "wait") {
      prev = history.pop();
    }
    if (!prev) return;
    entryRef.current = prev.entry;
    restoreState(prev.state);
  }, [bundle, restoreState]);

  // Editor preview: a bundle edit invalidates the step-back history, and the stage of the
  // current scene is rebuilt by replaying it from its entry to the same beat.
  const prevBundleRef = useRef(bundle);
  useEffect(() => {
    const oldBundle = prevBundleRef.current;
    prevBundleRef.current = bundle;
    if (oldBundle === bundle || !showDebugHud) return;
    if (oldBundle.project.id !== bundle.project.id) return; // re-init effect below handles it
    historyRef.current = [];
    const cur = engineStateRef.current;
    const entry = entryRef.current;
    const ref = playingSceneRef(oldBundle, cur);
    if (cur.run.phase !== "playing_scene" || !entry || !ref) return;
    const oldBeats = oldBundle.scenes[ref]?.beats ?? [];
    const newBeats = bundle.scenes[ref]?.beats ?? [];
    if (oldBeats === newBeats) return;
    // Beats have no ids; edits keep untouched beat objects, so follow the current one by identity.
    const curBeat = oldBeats[cur.run.currentBeatIndex];
    const moved = curBeat ? newBeats.indexOf(curBeat) : -1;
    const target = moved >= 0 ? moved : Math.min(cur.run.currentBeatIndex, newBeats.length - 1);
    if (target < 0) return;
    let s = step(bundle, entry.from, entry.command).state;
    while (
      sceneKey(s) === sceneKey(cur) &&
      s.run.phase === "playing_scene" &&
      s.run.currentBeatIndex < target
    ) {
      const next = step(bundle, s, { type: "ADVANCE" }).state;
      if (next === s) break;
      s = next;
    }
    if (sceneKey(s) !== sceneKey(cur) || s.run.currentBeatIndex !== target) return;
    // keep params tweaked in the debug HUD and meta gained since the scene was entered
    restoreState({ ...s, meta: cur.meta, run: { ...s.run, variables: cur.run.variables } });
  }, [bundle, showDebugHud, restoreState]);

  // Re-initialize when bundle or initialNodeId changes (e.g. editor preview)
  const prevInitKeyRef = useRef(`${bundle.project.id}:${initialNodeId ?? ""}`);
  useEffect(() => {
    const key = `${bundle.project.id}:${initialNodeId ?? ""}`;
    if (prevInitKeyRef.current === key) return;
    prevInitKeyRef.current = key;
    historyRef.current = [];
    clearWaitTimer();
    const savedMeta = storageAdapter.loadMeta(bundle.project.id);
    const base = createInitialState(bundle, savedMeta);
    const cmd: EngineCommand = initialNodeId
      ? { type: "JUMP_TO_NODE", nodeId: initialNodeId, ignoreUnlockGate }
      : { type: "START" };
    const res = step(bundle, base, cmd);
    entryRef.current = { from: base, command: cmd };
    setEngineState(res.state);
    handleEvents(res.events, dispatch);
  }, [bundle, initialNodeId, ignoreUnlockGate, clearWaitTimer, storageAdapter, handleEvents, dispatch]);

  const currentNode: GraphNode | undefined = useMemo(
    () => bundle.graph.nodes.find((n) => n.id === engineState.run.currentNodeId),
    [bundle, engineState.run.currentNodeId]
  );

  const displayNode: GraphNode | undefined = useMemo(
    () => displayBundle.graph.nodes.find((n) => n.id === engineState.run.currentNodeId),
    [displayBundle, engineState.run.currentNodeId]
  );

  const currentBeat = useMemo(
    () => getCurrentBeat(bundle, engineState),
    [bundle, engineState]
  );

  const displayBeat = useMemo(
    () => getCurrentBeat(displayBundle, engineState),
    [displayBundle, engineState]
  );

  const activeText = useMemo(() => {
    if (!displayBeat) return "";
    if (displayBeat.type === "vn") return displayBeat.text;
    if (displayBeat.type === "cutscene" && displayBeat.mode === "fullscreen_cg") {
      return displayBeat.caption ?? "";
    }
    if (displayBeat.type === "cutscene" && displayBeat.mode === "panel_sequence") {
      const panel = displayBeat.panels[engineState.run.currentSubStepIndex];
      return panel?.caption ?? "";
    }
    return "";
  }, [displayBeat, engineState.run.currentSubStepIndex]);

  // Typewriter reveal effect
  useEffect(() => {
    if (instantText || !activeText) {
      setRevealedChars(activeText.length);
      return;
    }
    setRevealedChars(0);
    const stepMs = Math.max(12, Math.floor(1000 / TYPEWRITER_CPS));
    const interval = setInterval(() => {
      setRevealedChars((c) => {
        if (c + 1 >= activeText.length) {
          clearInterval(interval);
          return activeText.length;
        }
        return c + 1;
      });
    }, stepMs);
    return () => clearInterval(interval);
  }, [
    activeText,
    instantText,
    engineState.run.currentNodeId,
    engineState.run.currentBeatIndex,
    engineState.run.currentSubStepIndex
  ]);

  const isTyping = revealedChars < activeText.length;

  const handleStageAdvance = useCallback(() => {
    if (flowchartOpen) return;
    if (engineState.run.phase !== "playing_scene") return;
    if (isTyping) {
      setRevealedChars(activeText.length);
      return;
    }
    dispatch({ type: "ADVANCE" });
  }, [flowchartOpen, engineState.run.phase, isTyping, activeText.length, dispatch]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      // keys on the debug node panel's own controls (editor beat timeline) are not game input
      if (e.target instanceof Element && e.target.closest(".bc-node-info")) return;
      if (e.key === "Escape" && flowchartOpen) {
        setFlowchartOpen(false);
        return;
      }
      if (e.key === "Backspace" && showDebugHud && !flowchartOpen) {
        e.preventDefault();
        stepBack();
        return;
      }
      if ((e.key === " " || e.key === "Enter") && engineState.run.phase === "playing_scene") {
        e.preventDefault();
        handleStageAdvance();
        return;
      }
      if (engineState.run.phase === "branch_choice" && currentNode?.type === "branch") {
        const idx = Number(e.key) - 1;
        const evaluated = evaluateBranchChoices(currentNode, engineState.run.variables);
        const item = evaluated.visibleChoices[idx];
        if (item && !item.locked) {
          dispatch({ type: "CHOOSE", choiceId: item.choice.id });
        }
      }
      if (
        (e.key === "f" || e.key === "F") &&
        (engineState.meta.unlockedFlowchart || ignoreUnlockGate)
      ) {
        setFlowchartOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    flowchartOpen,
    engineState.run.phase,
    engineState.meta.unlockedFlowchart,
    ignoreUnlockGate,
    currentNode,
    handleStageAdvance,
    dispatch,
    showDebugHud,
    stepBack
  ]);

  const resolveBgUrl = (bgId: string | null): string | null => {
    if (!bgId) return null;
    const rel = getImageAssetPath(bundle.project.assets.backgrounds[bgId]);
    return rel ? resolveAssetUrl(rel) : null;
  };

  const resolveCgUrl = (cgId: string): string | null => {
    const rel = getImageAssetPath(bundle.project.assets.cutscenes[cgId]);
    return rel ? resolveAssetUrl(rel) : null;
  };

  const resolveCharUrl = (charId: string, expression: string): string | null => {
    const rel = resolveCharacterExpressionPath(
      bundle.project.assets.characters[charId],
      expression
    );
    return rel ? resolveAssetUrl(rel) : null;
  };

  const resolveSpeakerInfo = () => {
    if (!displayBeat || displayBeat.type !== "vn") {
      return { name: null as string | null, color: undefined as string | undefined };
    }
    if (displayBeat.speakerCharacterId) {
      const char = displayBundle.project.assets.characters[displayBeat.speakerCharacterId];
      if (char) {
        return { name: displayBeat.speaker?.trim() || char.name, color: char.themeColor };
      }
    }
    if (displayBeat.speaker) {
      const matchedChar = Object.values(displayBundle.project.assets.characters).find(
        (c) => c.name === displayBeat.speaker
      );
      return { name: displayBeat.speaker, color: matchedChar?.themeColor };
    }
    return { name: null, color: undefined };
  };

  const getContrastText = (hex?: string): string => {
    if (!hex || !hex.startsWith("#") || hex.length !== 7) return "#090c14";
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.58 ? "#090c14" : "#f8fafc";
  };

  const speakerInfo = resolveSpeakerInfo();

  // Speaker focus: a character id, or a non-character speaker name (an off-stage voice dims everyone).
  const speakerKey =
    engineState.run.phase === "playing_scene" && displayBeat?.type === "vn"
      ? displayBeat.speakerCharacterId ??
        Object.entries(displayBundle.project.assets.characters).find(
          ([, c]) => c.name === displayBeat.speaker
        )?.[0] ??
        (displayBeat.speaker?.trim() || null)
      : null;
  const charLayouts = layoutStageCharacters(engineState.run.stage.characters, speakerKey);

  const chapterBadge =
    (displayNode?.chapterId
      ? displayBundle.graph.chapters?.find((c) => c.id === displayNode.chapterId)?.title
      : undefined) ?? displayNode?.chapter;

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.setMuted(next);
  };

  const canOpenFlowchart = engineState.meta.unlockedFlowchart || ignoreUnlockGate;
  const bgUrl = resolveBgUrl(engineState.run.stage.bg);
  const transitionClass =
    activeTransition !== "none" ? `bc-trans-${activeTransition}` : "";

  // translate="no": browser machine translation fights the typewriter re-renders (KO/EN flicker); game i18n is ours
  return (
    <div className={`bc-player ${className}`} translate="no">
      {/* Top HUD */}
      <header className="bc-hud">
        <div className="bc-hud-left">
          <span className="bc-hud-title">{displayBundle.project.title}</span>
          {chapterBadge && (
            <span className="bc-hud-chip">{chapterBadge}</span>
          )}
          {displayNode && (
            <span className="bc-hud-node-name">{displayNode.title}</span>
          )}
          {engineState.run.activeSceneRefOverride && (
            <span className="bc-hud-chip bc-hud-chip-dejavu">{copy.retryCutsceneBadge}</span>
          )}
        </div>
        <div className="bc-hud-right">
          {availableLocales.length > 1 && (
            <label className="bc-hud-locale">
              <Globe size={14} aria-hidden="true" />
              <select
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
          )}
          {showDebugHud && (
            <button
              type="button"
              className={`bc-hud-btn ${debugHudExpanded ? "bc-hud-btn-debug-on" : ""}`}
              onClick={() => setDebugHudExpanded((v) => !v)}
              title={copy.debugHudToggleTitle}
            >
              <SlidersHorizontal size={14} />
              <span>{copy.debugHudLabel}</span>
            </button>
          )}
          <button
            type="button"
            className={`bc-hud-btn ${canOpenFlowchart ? "bc-hud-btn-accent" : "bc-hud-btn-locked"}`}
            disabled={!canOpenFlowchart}
            title={
              canOpenFlowchart
                ? copy.flowchartOpenTitle
                : copy.flowchartLockedTitle
            }
            onClick={() => setFlowchartOpen(true)}
          >
            {canOpenFlowchart ? <GitBranch size={15} /> : <Lock size={15} />}
            <span>{copy.flowchartLabel}</span>
          </button>
          <button
            type="button"
            className="bc-hud-btn"
            onClick={() => {
              setFlowchartUnlockedBanner(false);
              dispatch({ type: "RESET_RUN" });
            }}
            title={copy.restartTitle}
          >
            <RotateCcw size={15} />
            <span>{copy.restartLabel}</span>
          </button>
          <button
            type="button"
            className="bc-icon-btn"
            onClick={toggleMute}
            aria-label={muted ? copy.unmuteAria : copy.muteAria}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          {onClose && (
            <button
              type="button"
              className="bc-icon-btn bc-close-btn"
              onClick={onClose}
              aria-label={copy.closePlayerAria}
            >
              <X size={17} />
            </button>
          )}
        </div>
      </header>

      {/* Editor Preview Only: Live Hidden Parameter Debug HUD */}
      {showDebugHud && debugHudExpanded && (
        <div className="bc-debug-hud" aria-label={copy.debugHudAria}>
          <span className="bc-debug-label">PARAMS (INT)</span>
          {Object.keys(bundle.project.variables).length === 0 ? (
            <span className="bc-debug-empty">
              {copy.noVariablesDefined}
            </span>
          ) : (
            <div className="bc-debug-items">
              {Object.entries(bundle.project.variables).map(([varId, def]) => {
                const val = engineState.run.variables[varId] ?? def.defaultValue;
                const delta = engineState.run.lastVariableDeltas[varId] ?? 0;
                return (
                  <div key={varId} className="bc-debug-pill">
                    <span className="bc-debug-var-name" title={def.description || varId}>
                      {def.label}
                    </span>
                    <button
                      type="button"
                      className="bc-debug-step"
                      aria-label={copy.decreaseParam(def.label)}
                      onClick={() =>
                        dispatch({
                          type: "SET_VARIABLE_DEBUG",
                          variableId: varId,
                          value: val - 1
                        })
                      }
                    >
                      -1
                    </button>
                    <input
                      type="number"
                      step={1}
                      aria-label={copy.paramValue(def.label)}
                      className="bc-debug-input"
                      value={val}
                      onChange={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        if (!Number.isNaN(parsed)) {
                          dispatch({
                            type: "SET_VARIABLE_DEBUG",
                            variableId: varId,
                            value: parsed
                          });
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="bc-debug-step"
                      aria-label={copy.increaseParam(def.label)}
                      onClick={() =>
                        dispatch({
                          type: "SET_VARIABLE_DEBUG",
                          variableId: varId,
                          value: val + 1
                        })
                      }
                    >
                      +1
                    </button>
                    {delta !== 0 && (
                      <span
                        className={`bc-debug-delta ${
                          delta > 0 ? "bc-delta-pos" : "bc-delta-neg"
                        }`}
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="bc-body">
      {/* Main Stage */}
      <div className="bc-stage-frame">
      <main
        className={`bc-stage ${transitionClass}`}
        onAnimationEnd={() => setActiveTransition("none")}
        onClick={handleStageAdvance}
      >
        {/* Background Layer */}
        <div className="bc-layer-bg">
          {engineState.run.stage.bg ? (
            <AssetVisual
              src={bgUrl}
              alt={engineState.run.stage.bg}
              assetId={engineState.run.stage.bg}
              kind="bg"
              className="bc-bg-img"
            />
          ) : (
            <div className="bc-bg-empty" />
          )}
        </div>

        {/* Character Layer (visible during VN & Branch Choice) */}
        {(currentBeat?.type !== "cutscene" || engineState.run.phase !== "playing_scene") && (
          <div className="bc-layer-chars">
            {engineState.run.stage.characters.map((ch, i) => {
              const charDef = displayBundle.project.assets.characters[ch.id];
              const layout = charLayouts[i]!;
              return (
                <div
                  key={`${ch.id}-${ch.slot}`}
                  className={`bc-char-slot bc-char-${ch.slot}${layout.active ? "" : " bc-char-dim"}`}
                  style={{
                    transform: `translateX(${layout.offsetX}cqw) scale(${layout.scale})`,
                    zIndex: layout.zIndex,
                    filter: layout.active
                      ? undefined
                      : `brightness(${CHARACTER_GROUP_LAYOUT.inactiveBrightness})`
                  }}
                >
                  <AssetVisual
                    src={resolveCharUrl(ch.id, ch.expression)}
                    alt={`${charDef?.name ?? ch.id} (${ch.expression})`}
                    assetId={`${ch.id}:${ch.expression}`}
                    kind="character"
                    className="bc-char-img"
                    style={{
                      transform: characterTransform(charDef, ch.flip),
                      transformOrigin: "bottom center"
                    }}
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Cutscene Layer: Fullscreen CG */}
        {engineState.run.phase === "playing_scene" &&
          displayBeat?.type === "cutscene" &&
          displayBeat.mode === "fullscreen_cg" && (
            <div className="bc-layer-cutscene">
              <AssetVisual
                src={resolveCgUrl(displayBeat.image)}
                alt={displayBeat.caption ?? displayBeat.image}
                assetId={displayBeat.image}
                kind="cg"
                className="bc-cg-img"
              />
              {displayBeat.caption && (
                <div className="bc-caption-bar">
                  <p>{activeText.slice(0, revealedChars)}</p>
                  {!isTyping && <span className="bc-advance-hint">{copy.clickToContinue}</span>}
                </div>
              )}
            </div>
          )}

        {/* Cutscene Layer: Graphic Novel Panel Sequence */}
        {engineState.run.phase === "playing_scene" &&
          displayBeat?.type === "cutscene" &&
          displayBeat.mode === "panel_sequence" && (() => {
            const layouts = displayBeat.panels.map((p) => p.layout);
            const isQuad = displayBeat.panels.length >= 4;
            const allVertical =
              !isQuad &&
              layouts.length > 0 &&
              layouts.every((l) => l === "top" || l === "bottom");
            const allHorizontal =
              !isQuad &&
              layouts.length > 0 &&
              layouts.every((l) => l === "left" || l === "right");
            const hasTop = layouts.includes("top");
            const hasBottom = layouts.includes("bottom");
            const gridMode = isQuad
              ? "quad"
              : allVertical
              ? "vertical"
              : allHorizontal
              ? "horizontal"
              : "comic";

            return (
              <div className="bc-layer-panels">
                <div
                  className={`bc-panel-grid bc-panel-mode-${gridMode} ${
                    hasTop ? "bc-has-top" : ""
                  } ${hasBottom ? "bc-has-bottom" : ""}`}
                >
                  {displayBeat.panels.map((panel, idx) => {
                    const revealed = idx <= engineState.run.currentSubStepIndex;
                    const active = idx === engineState.run.currentSubStepIndex;
                    if (!revealed) return null;
                    const uniqueVertical =
                      allVertical &&
                      displayBeat.panels.length === 2 &&
                      layouts[0] !== layouts[1];
                    const uniqueHorizontal =
                      allHorizontal &&
                      displayBeat.panels.length === 2 &&
                      layouts[0] !== layouts[1];
                    const pinClass =
                      gridMode === "comic" || uniqueVertical || uniqueHorizontal
                        ? `bc-panel-pin-${panel.layout}`
                        : "";
                    return (
                      <div
                        key={`${panel.image}-${idx}`}
                        className={`bc-comic-panel bc-panel-layout-${panel.layout} ${pinClass} ${
                          active ? "bc-comic-panel-active" : "bc-comic-panel-past"
                        }`}
                      >
                        <AssetVisual
                          src={resolveCgUrl(panel.image)}
                          alt={panel.caption ?? panel.image}
                          assetId={panel.image}
                          kind="cg"
                          className="bc-comic-panel-img"
                        />
                        {panel.caption && (
                          <div className="bc-comic-caption">
                            {active ? activeText.slice(0, revealedChars) : panel.caption}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="bc-panel-footer">
                  <span>
                    {copy.panelProgress(engineState.run.currentSubStepIndex + 1, displayBeat.panels.length)}
                  </span>
                  <span className="bc-advance-hint">
                    {copy.panelNextHint}
                  </span>
                </div>
              </div>
            );
          })()}

        {/* VN Dialogue Box */}
        {engineState.run.phase === "playing_scene" && currentBeat?.type === "vn" && (
          <div className="bc-dialogue-wrap">
            <div className="bc-dialogue-box">
              {speakerInfo.name && (
                <div
                  className="bc-speaker-badge"
                  style={
                    speakerInfo.color
                      ? {
                          backgroundColor: speakerInfo.color,
                          color: getContrastText(speakerInfo.color)
                        }
                      : undefined
                  }
                >
                  {speakerInfo.name}
                </div>
              )}
              <p className="bc-dialogue-text">{activeText.slice(0, revealedChars)}</p>
              <div className="bc-dialogue-footer">
                <span className="bc-advance-hint">
                  {isTyping ? copy.clickImmediate : copy.clickSpaceHint}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Wait indicator */}
        {engineState.run.phase === "playing_scene" && currentBeat?.type === "wait" && (
          <div className="bc-wait-pill">…</div>
        )}

        {/* Branch Choice Overlay */}
        {engineState.run.phase === "branch_choice" &&
          displayNode?.type === "branch" && (() => {
            const evaluated = evaluateBranchChoices(
              displayNode,
              engineState.run.variables
            );
            return (
              <div
                className="bc-choice-overlay"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bc-choice-panel">
                  <div className="bc-choice-eyebrow">
                    <GitBranch size={14} /> BRANCH · {displayNode.title}
                  </div>
                  <h2 className="bc-choice-prompt">{displayNode.prompt}</h2>
                  {evaluated.usedSoftLockFallback && showDebugHud && (
                    <div className="bc-debug-fallback-warn">
                      {copy.debugSoftLockWarn}
                    </div>
                  )}
                  <div className="bc-choice-list">
                    {evaluated.visibleChoices.map(({ choice, locked, lockedHint }, idx) => {
                      const seen = engineState.meta.selectedChoiceIds.includes(choice.id);
                      return (
                        <button
                          key={choice.id}
                          type="button"
                          disabled={locked}
                          className={`bc-choice-btn ${seen ? "bc-choice-seen" : ""} ${
                            locked ? "bc-choice-locked" : ""
                          }`}
                          onClick={() => {
                            if (!locked) {
                              dispatch({ type: "CHOOSE", choiceId: choice.id });
                            }
                          }}
                        >
                          <span className="bc-choice-num">
                            {locked ? <Lock size={13} /> : idx + 1}
                          </span>
                          <span className="bc-choice-text">
                            {choice.text}
                            {locked && lockedHint && (
                              <span className="bc-choice-locked-hint">{lockedHint}</span>
                            )}
                          </span>
                          {locked ? (
                            <span className="bc-choice-locked-tag">{copy.lockedTag}</span>
                          ) : seen ? (
                            <span className="bc-choice-seen-tag">
                              <Check size={13} /> {copy.selectedTag}
                            </span>
                          ) : (
                            <ChevronRight size={16} className="bc-choice-arrow" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}

        {/* Game Over Overlay */}
        {engineState.run.phase === "game_over" && displayNode?.type === "ending" && (
          <div
            className="bc-ending-overlay bc-ending-gameover"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bc-ending-card">
              <div className="bc-ending-badge bc-badge-crimson">
                <Skull size={16} /> GAME OVER · {displayNode.endingCode}
              </div>
              <h2 className="bc-ending-title">{displayNode.title}</h2>
              <p className="bc-ending-desc">
                {copy.gameOverDesc}
              </p>
              <div className="bc-ending-actions">
                {bundle.project.rewind.allowGameOverRetry && (
                  <button
                    type="button"
                    className="bc-btn bc-btn-crimson"
                    onClick={() => dispatch({ type: "RETRY_LAST_BRANCH" })}
                  >
                    <RotateCcw size={16} /> {copy.retryLastBranch}
                  </button>
                )}
                {canOpenFlowchart && (
                  <button
                    type="button"
                    className="bc-btn bc-btn-secondary"
                    onClick={() => setFlowchartOpen(true)}
                  >
                    <GitBranch size={16} /> {copy.openFlowchart}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Story Ending Overlay */}
        {engineState.run.phase === "story_ending" && displayNode?.type === "ending" && (
          <div
            className="bc-ending-overlay bc-ending-story"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bc-ending-card">
              <div className="bc-ending-badge bc-badge-emerald">
                <Sparkles size={16} /> STORY ENDING · {displayNode.endingCode}
              </div>
              <h2 className="bc-ending-title">{displayNode.title}</h2>
              {flowchartUnlockedBanner && (
                <div className="bc-unlock-banner">{copy.flowchartUnlockedToast}</div>
              )}
              <p className="bc-ending-desc">
                {copy.unlockedEndingsPrefix}
                <strong>{engineState.meta.unlockedEndings.length}</strong>
                {copy.unlockedEndingsSuffix}
              </p>
              <div className="bc-ending-actions">
                {canOpenFlowchart && (
                  <button
                    type="button"
                    className="bc-btn bc-btn-emerald"
                    onClick={() => setFlowchartOpen(true)}
                  >
                    <GitBranch size={16} /> {copy.openFlowchart}
                  </button>
                )}
                <button
                  type="button"
                  className="bc-btn bc-btn-secondary"
                  onClick={() => {
                    setFlowchartUnlockedBanner(false);
                    dispatch({ type: "RESET_RUN" });
                  }}
                >
                  <RotateCcw size={16} /> {copy.playAgainFromStart}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
      </div>

      {/* Editor Preview Only: current node info, toggled with the Debug HUD */}
      {showDebugHud && debugHudExpanded && (
        <aside
          className={`bc-node-info ${renderNodePanel ? "bc-node-info-wide" : ""}`}
          aria-label={copy.nodeInfoAria}
        >
          <span className="bc-debug-label">NODE</span>
          {currentNode ? (
            <dl className="bc-node-info-list">
              <dt>id</dt>
              <dd className="bc-mono">{currentNode.id}</dd>
              <dt>type</dt>
              <dd>{currentNode.type}</dd>
              <dt>title</dt>
              <dd>{currentNode.title}</dd>
              {currentNode.chapterId && (
                <>
                  <dt>chapter</dt>
                  <dd>
                    {bundle.graph.chapters?.find((c) => c.id === currentNode.chapterId)?.title ??
                      currentNode.chapterId}
                  </dd>
                </>
              )}
              <dt>phase</dt>
              <dd>{engineState.run.phase}</dd>
              {(() => {
                const sceneRef =
                  engineState.run.activeSceneRefOverride ??
                  ("sceneRef" in currentNode ? currentNode.sceneRef : undefined);
                if (!sceneRef) return null;
                const beatCount = bundle.scenes[sceneRef]?.beats.length ?? 0;
                return (
                  <>
                    <dt>scene</dt>
                    <dd className="bc-mono">
                      {sceneRef}
                      {engineState.run.activeSceneRefOverride ? " ↺" : ""}
                    </dd>
                    <dt>beat</dt>
                    <dd>
                      {Math.min(engineState.run.currentBeatIndex + 1, beatCount)} / {beatCount}
                      {currentBeat &&
                        ` · ${currentBeat.type}${
                          currentBeat.type === "cutscene" ? `:${currentBeat.mode}` : ""
                        }`}
                      {currentBeat?.type === "cutscene" &&
                        currentBeat.mode === "panel_sequence" &&
                        ` · panel ${engineState.run.currentSubStepIndex + 1}`}
                    </dd>
                  </>
                );
              })()}
              {speakerKey && (
                <>
                  <dt>speaker</dt>
                  <dd className="bc-mono">{speakerKey}</dd>
                </>
              )}
              <dt>bg</dt>
              <dd className="bc-mono">{engineState.run.stage.bg ?? "—"}</dd>
              <dt>bgm</dt>
              <dd className="bc-mono">{engineState.run.stage.bgm ?? "—"}</dd>
              <dt>cast</dt>
              <dd>
                {engineState.run.stage.characters.length === 0
                  ? "—"
                  : engineState.run.stage.characters.map((ch, i) => (
                      <div
                        key={`${ch.id}-${i}`}
                        className={`bc-mono ${charLayouts[i]?.active ? "" : "bc-node-info-dim"}`}
                      >
                        {ch.slot} · {ch.id}:{ch.expression}
                        {ch.flip ? " ⇋" : ""}
                      </div>
                    ))}
              </dd>
              <dt>next</dt>
              <dd>
                {(currentNode.type === "scene"
                  ? [["", currentNode.nextNodeId] as const]
                  : currentNode.type === "branch"
                  ? currentNode.choices.map((c) => [c.text, c.targetNodeId] as const)
                  : currentNode.type === "condition"
                  ? [
                      ...currentNode.rules.map((r) => [r.label ?? r.id, r.targetNodeId] as const),
                      ["default", currentNode.defaultTargetNodeId] as const
                    ]
                  : []
                ).map(([label, target], i) => (
                  <div key={`${target}-${i}`} className="bc-mono" title={label}>
                    → {target}
                  </div>
                ))}
                {currentNode.type === "ending" && `${currentNode.endingType} · ${currentNode.endingCode}`}
              </dd>
            </dl>
          ) : (
            <span className="bc-debug-empty">{copy.noNode}</span>
          )}
          {renderNodePanel &&
            currentNode &&
            renderNodePanel({
              nodeId: currentNode.id,
              sceneRef:
                engineState.run.phase === "playing_scene"
                  ? playingSceneRef(bundle, engineState)
                  : null,
              beatIndex: engineState.run.currentBeatIndex
            })}
        </aside>
      )}
      </div>

      {/* In-Game Flowchart Modal */}
      {flowchartOpen && (
        <FlowchartModal
          bundle={displayBundle}
          meta={engineState.meta}
          currentNodeId={engineState.run.currentNodeId}
          onJumpToNode={(nodeId) => {
            setFlowchartOpen(false);
            dispatch({ type: "JUMP_TO_NODE", nodeId, ignoreUnlockGate });
          }}
          onClose={() => setFlowchartOpen(false)}
        />
      )}
    </div>
  );
};
