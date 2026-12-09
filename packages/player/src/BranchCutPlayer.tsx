import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BrowserStorageAdapter,
  createInitialState,
  evaluateBranchChoices,
  getCurrentBeat,
  getImageAssetPath,
  resolveCharacterExpressionPath,
  step,
  type EngineCommand,
  type EngineState,
  type GraphNode,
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
  SlidersHorizontal
} from "lucide-react";
import { StoryAudioEngine, type AssetUrlResolver } from "./audio.js";
import { AssetPreloader } from "./preloader.js";
import { AssetVisual } from "./AssetVisual.js";
import { FlowchartModal } from "./FlowchartModal.js";

export interface BranchCutPlayerProps {
  bundle: StoryBundle;
  /** Optional starting node ID (used by Editor "Play from selected node"). */
  initialNodeId?: string;
  /** Bypass flowchart unlock gate when jumping to initialNodeId (Editor preview). */
  ignoreUnlockGate?: boolean;
  /** Maps project-relative asset paths (e.g. "assets/bg/a.png") to loadable URLs. */
  resolveAssetUrl?: AssetUrlResolver;
  /** Persistence adapter for MetaSave and RunSession. Defaults to BrowserStorageAdapter. */
  storage?: SaveStorageAdapter;
  /** Disable typewriter animation (useful for fast testing or accessibility). */
  instantText?: boolean;
  /** Show live hidden-parameter Debug HUD (default false for game builds; true in Editor preview). */
  showDebugHud?: boolean;
  /** Optional close button handler when embedded inside Editor modal. */
  onClose?: () => void;
  className?: string;
}

const TYPEWRITER_CPS = 48; // characters per second

export const BranchCutPlayer: React.FC<BranchCutPlayerProps> = ({
  bundle,
  initialNodeId,
  ignoreUnlockGate = false,
  resolveAssetUrl = (p) => p,
  storage,
  instantText = false,
  showDebugHud = false,
  onClose,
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
  const [lastUnlockToast, setLastUnlockToast] = useState<string | null>(null);

  // Initialize state from persisted MetaSave and start immediately
  const [engineState, setEngineState] = useState<EngineState>(() => {
    const savedMeta = storageAdapter.loadMeta(bundle.project.id);
    const base = createInitialState(bundle, savedMeta);
    const startCmd: EngineCommand = initialNodeId
      ? { type: "JUMP_TO_NODE", nodeId: initialNodeId, ignoreUnlockGate: true }
      : { type: "START" };
    return step(bundle, base, startCmd).state;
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
              setLastUnlockToast("분기 지도(Flowchart)가 해금되었습니다!");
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

  const dispatch = useCallback(
    (command: EngineCommand) => {
      clearWaitTimer();
      audioRef.current?.unlock();
      const res = step(bundle, engineStateRef.current, command);
      engineStateRef.current = res.state;
      setEngineState(res.state);
      storageAdapter.saveRun(bundle.project.id, res.state.run);
      handleEvents(res.events, dispatch);
    },
    [bundle, clearWaitTimer, handleEvents, storageAdapter]
  );

  // Re-initialize when bundle or initialNodeId changes (e.g. editor preview)
  const prevInitKeyRef = useRef(`${bundle.project.id}:${initialNodeId ?? ""}`);
  useEffect(() => {
    const key = `${bundle.project.id}:${initialNodeId ?? ""}`;
    if (prevInitKeyRef.current === key) return;
    prevInitKeyRef.current = key;
    clearWaitTimer();
    const savedMeta = storageAdapter.loadMeta(bundle.project.id);
    const base = createInitialState(bundle, savedMeta);
    const cmd: EngineCommand = initialNodeId
      ? { type: "JUMP_TO_NODE", nodeId: initialNodeId, ignoreUnlockGate: true }
      : { type: "START" };
    const res = step(bundle, base, cmd);
    setEngineState(res.state);
    handleEvents(res.events, dispatch);
  }, [bundle, initialNodeId, clearWaitTimer, storageAdapter, handleEvents, dispatch]);

  const currentNode: GraphNode | undefined = useMemo(
    () => bundle.graph.nodes.find((n) => n.id === engineState.run.currentNodeId),
    [bundle, engineState.run.currentNodeId]
  );

  const currentBeat = useMemo(
    () => getCurrentBeat(bundle, engineState),
    [bundle, engineState]
  );

  const activeText = useMemo(() => {
    if (!currentBeat) return "";
    if (currentBeat.type === "vn") return currentBeat.text;
    if (currentBeat.type === "cutscene" && currentBeat.mode === "fullscreen_cg") {
      return currentBeat.caption ?? "";
    }
    if (currentBeat.type === "cutscene" && currentBeat.mode === "panel_sequence") {
      const panel = currentBeat.panels[engineState.run.currentSubStepIndex];
      return panel?.caption ?? "";
    }
    return "";
  }, [currentBeat, engineState.run.currentSubStepIndex]);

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
      if (e.key === "Escape" && flowchartOpen) {
        setFlowchartOpen(false);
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
    dispatch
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
    if (!currentBeat || currentBeat.type !== "vn") {
      return { name: null as string | null, color: undefined as string | undefined };
    }
    if (currentBeat.speakerCharacterId) {
      const char = bundle.project.assets.characters[currentBeat.speakerCharacterId];
      if (char) {
        return { name: currentBeat.speaker?.trim() || char.name, color: char.themeColor };
      }
    }
    if (currentBeat.speaker) {
      const matchedChar = Object.values(bundle.project.assets.characters).find(
        (c) => c.name === currentBeat.speaker
      );
      return { name: currentBeat.speaker, color: matchedChar?.themeColor };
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
          <span className="bc-hud-title">{bundle.project.title}</span>
          {currentNode?.chapter && (
            <span className="bc-hud-chip">{currentNode.chapter}</span>
          )}
          {currentNode && (
            <span className="bc-hud-node-name">{currentNode.title}</span>
          )}
          {engineState.run.activeSceneRefOverride && (
            <span className="bc-hud-chip bc-hud-chip-dejavu">↺ 재시도 컷신</span>
          )}
        </div>
        <div className="bc-hud-right">
          {showDebugHud && (
            <button
              type="button"
              className={`bc-hud-btn ${debugHudExpanded ? "bc-hud-btn-debug-on" : ""}`}
              onClick={() => setDebugHudExpanded((v) => !v)}
              title="히든 파라미터 디버그 HUD 토글"
            >
              <SlidersHorizontal size={14} />
              <span>디버그 HUD</span>
            </button>
          )}
          <button
            type="button"
            className={`bc-hud-btn ${canOpenFlowchart ? "bc-hud-btn-accent" : "bc-hud-btn-locked"}`}
            disabled={!canOpenFlowchart}
            title={
              canOpenFlowchart
                ? "분기 지도 열기 (F)"
                : "첫 엔딩을 달성하면 분기 지도가 해금됩니다"
            }
            onClick={() => setFlowchartOpen(true)}
          >
            {canOpenFlowchart ? <GitBranch size={15} /> : <Lock size={15} />}
            <span>분기 지도</span>
          </button>
          <button
            type="button"
            className="bc-hud-btn"
            onClick={() => {
              setLastUnlockToast(null);
              dispatch({ type: "RESET_RUN" });
            }}
            title="처음부터 다시 플레이"
          >
            <RotateCcw size={15} />
            <span>처음부터</span>
          </button>
          <button
            type="button"
            className="bc-icon-btn"
            onClick={toggleMute}
            aria-label={muted ? "음소거 해제" : "음소거"}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          {onClose && (
            <button
              type="button"
              className="bc-icon-btn bc-close-btn"
              onClick={onClose}
              aria-label="플레이어 닫기"
            >
              <X size={17} />
            </button>
          )}
        </div>
      </header>

      {/* Editor Preview Only: Live Hidden Parameter Debug HUD */}
      {showDebugHud && debugHudExpanded && (
        <div className="bc-debug-hud" aria-label="히든 파라미터 디버그 HUD">
          <span className="bc-debug-label">PARAMS (INT)</span>
          {Object.keys(bundle.project.variables).length === 0 ? (
            <span className="bc-debug-empty">
              정의된 히든 파라미터 없음 (에셋 라이브러리 → 파라미터 탭에서 추가)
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
                      aria-label={`${def.label} 감소`}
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
                      aria-label={`${def.label} 값`}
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
                      aria-label={`${def.label} 증가`}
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

      {/* Main Stage */}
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
            {engineState.run.stage.characters.map((ch) => {
              const charDef = bundle.project.assets.characters[ch.id];
              const scale = charDef?.scale ?? 1;
              const offsetY = charDef?.offsetY ?? 0;
              return (
                <div
                  key={`${ch.id}-${ch.slot}`}
                  className={`bc-char-slot bc-char-${ch.slot}`}
                >
                  <AssetVisual
                    src={resolveCharUrl(ch.id, ch.expression)}
                    alt={`${charDef?.name ?? ch.id} (${ch.expression})`}
                    assetId={`${ch.id}:${ch.expression}`}
                    kind="character"
                    className="bc-char-img"
                    style={{
                      transform: `translateY(${offsetY}px) scale(${scale})`,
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
          currentBeat?.type === "cutscene" &&
          currentBeat.mode === "fullscreen_cg" && (
            <div className="bc-layer-cutscene">
              <AssetVisual
                src={resolveCgUrl(currentBeat.image)}
                alt={currentBeat.caption ?? currentBeat.image}
                assetId={currentBeat.image}
                kind="cg"
                className="bc-cg-img"
              />
              {currentBeat.caption && (
                <div className="bc-caption-bar">
                  <p>{activeText.slice(0, revealedChars)}</p>
                  {!isTyping && <span className="bc-advance-hint">클릭하여 계속 ▸</span>}
                </div>
              )}
            </div>
          )}

        {/* Cutscene Layer: Graphic Novel Panel Sequence */}
        {engineState.run.phase === "playing_scene" &&
          currentBeat?.type === "cutscene" &&
          currentBeat.mode === "panel_sequence" && (() => {
            const layouts = currentBeat.panels.map((p) => p.layout);
            const isQuad = currentBeat.panels.length >= 4;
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
                  {currentBeat.panels.map((panel, idx) => {
                    const revealed = idx <= engineState.run.currentSubStepIndex;
                    const active = idx === engineState.run.currentSubStepIndex;
                    if (!revealed) return null;
                    const uniqueVertical =
                      allVertical &&
                      currentBeat.panels.length === 2 &&
                      layouts[0] !== layouts[1];
                    const uniqueHorizontal =
                      allHorizontal &&
                      currentBeat.panels.length === 2 &&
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
                    패널 {engineState.run.currentSubStepIndex + 1} / {currentBeat.panels.length}
                  </span>
                  <span className="bc-advance-hint">
                    클릭 또는 Space로 다음 컷 ▸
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
                  {isTyping ? "클릭하여 즉시 표시" : "클릭 / Space ▸"}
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
          currentNode?.type === "branch" && (() => {
            const evaluated = evaluateBranchChoices(
              currentNode,
              engineState.run.variables
            );
            return (
              <div
                className="bc-choice-overlay"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bc-choice-panel">
                  <div className="bc-choice-eyebrow">
                    <GitBranch size={14} /> BRANCH · {currentNode.title}
                  </div>
                  <h2 className="bc-choice-prompt">{currentNode.prompt}</h2>
                  {evaluated.usedSoftLockFallback && showDebugHud && (
                    <div className="bc-debug-fallback-warn">
                      [디버그] 모든 선택지가 조건 미충족 상태여서 소프트락 방어 폴백이 활성화되었습니다.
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
                            <span className="bc-choice-locked-tag">잠김</span>
                          ) : seen ? (
                            <span className="bc-choice-seen-tag">
                              <Check size={13} /> 선택함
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
        {engineState.run.phase === "game_over" && currentNode?.type === "ending" && (
          <div
            className="bc-ending-overlay bc-ending-gameover"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bc-ending-card">
              <div className="bc-ending-badge bc-badge-crimson">
                <Skull size={16} /> GAME OVER · {currentNode.endingCode}
              </div>
              <h2 className="bc-ending-title">{currentNode.title}</h2>
              <p className="bc-ending-desc">
                치명적인 함정에 걸렸습니다. 직전 분기점으로 즉시 되돌아가 다른 선택을 시도할 수 있습니다.
              </p>
              <div className="bc-ending-actions">
                {bundle.project.rewind.allowGameOverRetry && (
                  <button
                    type="button"
                    className="bc-btn bc-btn-crimson"
                    onClick={() => dispatch({ type: "RETRY_LAST_BRANCH" })}
                  >
                    <RotateCcw size={16} /> 직전 분기점으로 돌아가기
                  </button>
                )}
                {canOpenFlowchart && (
                  <button
                    type="button"
                    className="bc-btn bc-btn-secondary"
                    onClick={() => setFlowchartOpen(true)}
                  >
                    <GitBranch size={16} /> 분기 지도 열기
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Story Ending Overlay */}
        {engineState.run.phase === "story_ending" && currentNode?.type === "ending" && (
          <div
            className="bc-ending-overlay bc-ending-story"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bc-ending-card">
              <div className="bc-ending-badge bc-badge-emerald">
                <Sparkles size={16} /> STORY ENDING · {currentNode.endingCode}
              </div>
              <h2 className="bc-ending-title">{currentNode.title}</h2>
              {lastUnlockToast && (
                <div className="bc-unlock-banner">{lastUnlockToast}</div>
              )}
              <p className="bc-ending-desc">
                달성한 엔딩: <strong>{engineState.meta.unlockedEndings.length}</strong>개 · 이제 분기 지도에서 경험한 모든 분기점으로 회귀해 숨겨진 결말을 탐색할 수 있습니다.
              </p>
              <div className="bc-ending-actions">
                {canOpenFlowchart && (
                  <button
                    type="button"
                    className="bc-btn bc-btn-emerald"
                    onClick={() => setFlowchartOpen(true)}
                  >
                    <GitBranch size={16} /> 분기 지도 열기
                  </button>
                )}
                <button
                  type="button"
                  className="bc-btn bc-btn-secondary"
                  onClick={() => {
                    setLastUnlockToast(null);
                    dispatch({ type: "RESET_RUN" });
                  }}
                >
                  <RotateCcw size={16} /> 처음부터 다시 플레이
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* In-Game Flowchart Modal */}
      {flowchartOpen && (
        <FlowchartModal
          bundle={bundle}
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
