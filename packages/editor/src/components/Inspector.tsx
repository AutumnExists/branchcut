import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  getAudioAssetKind,
  getAudioAssetLabel,
  getAudioAssetSources,
  getCharacterDefaultExpressionKey,
  getImageAssetLabel,
  getImageAssetPath,
  getImageAssetTags,
  outgoingTargets,
  resolveStaticStageAtNode,
  type Beat,
  type BranchNode,
  type CharacterPlacement,
  type CharacterSlot,
  type ChoiceLockedMode,
  type CompareOp,
  type ConditionNode,
  type EffectApplyPolicy,
  type EndingNode,
  type GraphNode,
  type PanelLayout,
  type ParameterCondition,
  type ParameterEffect,
  type ParameterOp,
  type RetryPlayMode,
  type SceneFile,
  type SceneNode,
  type StoryBundle,
  type TransitionType
} from "@branchcut/core";
import {
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  Flag,
  Image as ImageIcon,
  MessageSquare,
  Layers,
  Volume2,
  Clock,
  FolderKanban,
  Zap,
  RotateCcw,
  SlidersHorizontal,
  FlipHorizontal2
} from "lucide-react";
import {
  VisualAssetPicker,
  type VisualAssetOption
} from "./VisualAssetPicker.js";
import {
  AssetCopyBar,
  CopyButton,
  getAssetFileName
} from "./CopyButton.js";
import type { AssetLibraryOpenRequest } from "./AssetLibraryModal.js";

export interface InspectorProps {
  bundle: StoryBundle;
  selectedNodeId: string | null;
  resolveAssetUrl: (rel: string) => string;
  onUpdateBundle: (updater: (prev: StoryBundle) => StoryBundle) => void;
  onDeleteNode: (nodeId: string) => void;
  onOpenAssetLibrary: (req: AssetLibraryOpenRequest) => void;
  readOnly?: boolean;
  onNavigateChapter?: (id: string) => void;
  onNavigateNode?: (chapterId: string, nodeId: string) => void;
  /**
   * Play preview panel: show only what can be edited mid-play, i.e. the branch choices and
   * the timeline of the playing scene (sceneRef), highlighting the playing beat.
   */
  preview?: { sceneRef: string | null; beatIndex: number };
}

const TRANSITIONS: TransitionType[] = ["none", "fade", "flash", "shake", "wipe_left"];
const PANEL_LAYOUTS: Array<{ value: PanelLayout; label: string }> = [
  { value: "top", label: "top (상단 가로)" },
  { value: "bottom", label: "bottom (하단 가로)" },
  { value: "left", label: "left (좌측 세로)" },
  { value: "right", label: "right (우측 세로)" },
  { value: "center", label: "center (중앙 강조)" },
  { value: "full", label: "full (전체 화면)" }
];
const CHARACTER_SLOTS: Array<{ value: CharacterSlot; label: string }> = [
  { value: "left", label: "좌측 (left)" },
  { value: "center", label: "중앙 (center)" },
  { value: "right", label: "우측 (right)" }
];
const PARAM_OPS: Array<{ value: ParameterOp; label: string }> = [
  { value: "add", label: "+ 더하기 (add)" },
  { value: "sub", label: "- 빼기 (sub)" },
  { value: "mul", label: "× 비율 곱 (mul·버림)" },
  { value: "set", label: "= 값 설정 (set)" }
];
const COMPARE_OPS: CompareOp[] = [">=", ">", "<=", "<", "==", "!="];

export const Inspector: React.FC<InspectorProps> = ({
  bundle,
  selectedNodeId,
  resolveAssetUrl,
  onUpdateBundle,
  onDeleteNode,
  onOpenAssetLibrary,
  readOnly = false,
  onNavigateChapter,
  onNavigateNode,
  preview
}) => {
  const selectedNode: GraphNode | null = useMemo(
    () => bundle.graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [bundle.graph.nodes, selectedNodeId]
  );
  const beatListRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    beatListRef.current
      ?.querySelector(".ed-beat-card-current")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [preview?.sceneRef, preview?.beatIndex]);
  const [timelineTargetState, setTimelineTargetState] = useState<{
    nodeId: string;
    target: "main" | "retry";
  }>({ nodeId: "", target: "main" });

  const bgIds = Object.keys(bundle.project.assets.backgrounds);
  const cgIds = Object.keys(bundle.project.assets.cutscenes);
  const audioIds = Object.keys(bundle.project.assets.audio);
  const charIds = Object.keys(bundle.project.assets.characters);
  const varIds = Object.keys(bundle.project.variables);
  const sceneRefs = Object.keys(bundle.scenes);
  const english = bundle.project.locale.toLowerCase().startsWith("en");

  const getAudioFirstPath = (audioId: string | null | undefined): string | null => {
    if (!audioId) return null;
    return getAudioAssetSources(bundle.project.assets.audio[audioId])[0] ?? null;
  };

  const getCharacterExpressionPath = (
    charId: string,
    expression: string
  ): string | null => {
    const charDef = bundle.project.assets.characters[charId];
    return charDef ? getImageAssetPath(charDef.expressions[expression]) : null;
  };

  const renderConditionListEditor = (
    conditions: ParameterCondition[],
    onChange: (next: ParameterCondition[]) => void
  ) => (
    <div className="ed-cond-list">
      {conditions.map((cond, cIdx) => (
        <div key={cIdx} className="ed-cond-row">
          <select
            value={cond.variableId}
            onChange={(e) =>
              onChange(
                conditions.map((item, j) =>
                  j === cIdx ? { ...item, variableId: e.target.value } : item
                )
              )
            }
          >
            {varIds.map((vid) => (
              <option key={vid} value={vid}>
                {bundle.project.variables[vid]?.label ?? vid} ({vid})
              </option>
            ))}
          </select>
          <select
            value={cond.op}
            onChange={(e) =>
              onChange(
                conditions.map((item, j) =>
                  j === cIdx ? { ...item, op: e.target.value as CompareOp } : item
                )
              )
            }
          >
            {COMPARE_OPS.map((op) => (
              <option key={op} value={op}>
                {op}
              </option>
            ))}
          </select>
          <input
            type="number"
            step={1}
            value={cond.value}
            onChange={(e) =>
              onChange(
                conditions.map((item, j) =>
                  j === cIdx
                    ? { ...item, value: Math.trunc(Number(e.target.value) || 0) }
                    : item
                )
              )
            }
          />
          <button
            type="button"
            className="ed-icon-mini ed-icon-danger"
            onClick={() => onChange(conditions.filter((_, j) => j !== cIdx))}
          >
            <Trash2 size={11} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="ed-btn ed-btn-xs"
        onClick={() => {
          const firstVar = varIds[0];
          if (!firstVar) {
            onOpenAssetLibrary({
              tab: "variables",
              onAssetCreated: (newVarId) =>
                onChange([...conditions, { variableId: newVarId, op: ">=", value: 10 }])
            });
            return;
          }
          onChange([...conditions, { variableId: firstVar, op: ">=", value: 10 }]);
        }}
      >
        <Plus size={11} /> 조건 추가 (AND)
      </button>
    </div>
  );

  const renderEffectsSection = (
    effects: ParameterEffect[] | undefined,
    onChange: (next: ParameterEffect[] | undefined) => void
  ) => {
    const list = effects ?? [];
    return (
      <div className="ed-insp-section">
        <div className="ed-insp-top-row">
          <h3 className="ed-insp-heading">
            <Zap size={13} style={{ verticalAlign: "-2px" }} /> 파라미터 연산 (effects · {list.length})
          </h3>
          <button
            type="button"
            className="ed-btn ed-btn-xs"
            onClick={() => onOpenAssetLibrary({ tab: "variables" })}
          >
            <SlidersHorizontal size={11} /> 파라미터 관리
          </button>
        </div>
        {list.length > 0 && (
          <div className="ed-effects-list">
            {list.map((eff, eIdx) => (
              <div key={eIdx} className="ed-subcard ed-effect-card">
                <div className="ed-effect-row-top">
                  <select
                    value={eff.variableId}
                    onChange={(e) =>
                      onChange(
                        list.map((item, j) =>
                          j === eIdx ? { ...item, variableId: e.target.value } : item
                        )
                      )
                    }
                  >
                    {varIds.map((vid) => (
                      <option key={vid} value={vid}>
                        {bundle.project.variables[vid]?.label ?? vid} ({vid})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="ed-icon-mini ed-icon-danger"
                    onClick={() => {
                      const next = list.filter((_, j) => j !== eIdx);
                      onChange(next.length > 0 ? next : undefined);
                    }}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
                <div className="ed-effect-row-bottom">
                  <select
                    value={eff.op}
                    onChange={(e) =>
                      onChange(
                        list.map((item, j) =>
                          j === eIdx
                            ? { ...item, op: e.target.value as ParameterOp }
                            : item
                        )
                      )
                    }
                  >
                    {PARAM_OPS.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step={eff.op === "mul" ? 0.1 : 1}
                    value={eff.value}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      if (Number.isNaN(num)) return;
                      onChange(
                        list.map((item, j) =>
                          j === eIdx
                            ? { ...item, value: eff.op === "mul" ? num : Math.trunc(num) }
                            : item
                        )
                      );
                    }}
                  />
                  <select
                    value={eff.applyPolicy ?? "always"}
                    onChange={(e) =>
                      onChange(
                        list.map((item, j) =>
                          j === eIdx
                            ? {
                                ...item,
                                applyPolicy: e.target.value as EffectApplyPolicy
                              }
                            : item
                        )
                      )
                    }
                  >
                    <option value="always">매 진입</option>
                    <option value="once_per_run">런당 1회</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          className="ed-btn ed-btn-xs ed-btn-full"
          onClick={() => {
            const firstVar = varIds[0];
            if (!firstVar) {
              onOpenAssetLibrary({
                tab: "variables",
                onAssetCreated: (newVarId) =>
                  onChange([
                    ...list,
                    { variableId: newVarId, op: "add", value: 10, applyPolicy: "always" }
                  ])
              });
              return;
            }
            onChange([
              ...list,
              { variableId: firstVar, op: "add", value: 10, applyPolicy: "always" }
            ]);
          }}
        >
          <Plus size={12} /> 파라미터 연산 추가
        </button>
      </div>
    );
  };

  const bgOptions: VisualAssetOption[] = useMemo(
    () =>
      bgIds.map((id) => {
        const entry = bundle.project.assets.backgrounds[id];
        const path = getImageAssetPath(entry);
        return {
          id,
          label: getImageAssetLabel(id, entry),
          thumbnailUrl: path ? resolveAssetUrl(path) : null,
          tags: getImageAssetTags(entry)
        };
      }),
    [bgIds, bundle.project.assets.backgrounds, resolveAssetUrl]
  );

  const cgOptions: VisualAssetOption[] = useMemo(
    () =>
      cgIds.map((id) => {
        const entry = bundle.project.assets.cutscenes[id];
        const path = getImageAssetPath(entry);
        return {
          id,
          label: getImageAssetLabel(id, entry),
          thumbnailUrl: path ? resolveAssetUrl(path) : null
        };
      }),
    [cgIds, bundle.project.assets.cutscenes, resolveAssetUrl]
  );

  const charOptions: VisualAssetOption[] = useMemo(
    () =>
      charIds.map((id) => {
        const c = bundle.project.assets.characters[id]!;
        const defKey = getCharacterDefaultExpressionKey(c);
        const path = defKey ? getImageAssetPath(c.expressions[defKey]) : null;
        return {
          id,
          label: c.name,
          thumbnailUrl: path ? resolveAssetUrl(path) : null,
          colorDot: c.themeColor ?? "#f59e0b"
        };
      }),
    [charIds, bundle.project.assets.characters, resolveAssetUrl]
  );

  const getExpressionOptions = (charId: string): VisualAssetOption[] => {
    const c = bundle.project.assets.characters[charId];
    if (!c) return [];
    return Object.entries(c.expressions).map(([exprKey, entry]) => {
      const path = getImageAssetPath(entry);
      return {
        id: exprKey,
        label: getImageAssetLabel(exprKey, entry),
        thumbnailUrl: path ? resolveAssetUrl(path) : null
      };
    });
  };

  const renderAudioOptionLabel = (id: string) => {
    const entry = bundle.project.assets.audio[id];
    const kind = getAudioAssetKind(id, entry);
    const prefix = kind === "bgm" ? "[BGM] " : kind === "sfx" ? "[SFX] " : "";
    const label = getAudioAssetLabel(id, entry);
    return label === id ? `${prefix}${id}` : `${prefix}${label} (${id})`;
  };

  const renderCharacterEditor = (
    characters: CharacterPlacement[] | undefined,
    onChange: (next: CharacterPlacement[] | undefined) => void,
    inheritLabel: string
  ) => {
    const addCharacter = () => {
      const firstChar = charIds[0];
      if (!firstChar) {
        onOpenAssetLibrary({
          tab: "characters",
          onAssetCreated: (newCharId, newExprKey) => {
            onChange([
              ...(characters ?? []),
              {
                id: newCharId,
                expression: newExprKey ?? "default",
                slot: "center"
              }
            ]);
          }
        });
        return;
      }
      const charDef = bundle.project.assets.characters[firstChar]!;
      const firstExp = getCharacterDefaultExpressionKey(charDef) ?? "default";
      const usedSlots = new Set((characters ?? []).map((c) => c.slot));
      const freeSlot: CharacterSlot = !usedSlots.has("center")
        ? "center"
        : !usedSlots.has("left")
        ? "left"
        : "right";
      onChange([
        ...(characters ?? []),
        { id: firstChar, expression: firstExp, slot: freeSlot }
      ]);
    };

    return (
      <div className="ed-char-editor">
        <div className="ed-subcard-row">
          <span className="ed-field-label">
            등장 인물 / 위치{" "}
            {characters === undefined ? `(${inheritLabel})` : `(${characters.length}명)`}
          </span>
          <div className="ed-beat-controls">
            {characters !== undefined && (
              <button
                type="button"
                className="ed-btn ed-btn-xs"
                onClick={() => onChange(undefined)}
                title="이전 상태 자동 유지로 되돌리기"
              >
                유지
              </button>
            )}
            <button type="button" className="ed-btn ed-btn-xs" onClick={addCharacter}>
              <Plus size={11} /> 인물
            </button>
          </div>
        </div>

        {characters && characters.length > 0 && (
          <div className="ed-char-list">
            {characters.map((ch, cIdx) => {
              const exprOptions = getExpressionOptions(ch.id);
              const exprPath = getCharacterExpressionPath(ch.id, ch.expression);
              return (
                <div key={cIdx} className="ed-char-item">
                  <div className="ed-char-row-v2">
                    <VisualAssetPicker
                      value={ch.id}
                      options={charOptions}
                      placeholder="캐릭터"
                      quickCreateLabel="새 캐릭터 바로 등록..."
                      onSelect={(nextId) => {
                        const nextChar = bundle.project.assets.characters[nextId];
                        const nextExp = nextChar
                          ? getCharacterDefaultExpressionKey(nextChar) ?? "default"
                          : "default";
                        onChange(
                          characters.map((item, j) =>
                            j === cIdx ? { ...item, id: nextId, expression: nextExp } : item
                          )
                        );
                      }}
                      onQuickCreate={() =>
                        onOpenAssetLibrary({
                          tab: "characters",
                          onAssetCreated: (newCharId, newExprKey) => {
                            onChange(
                              characters.map((item, j) =>
                                j === cIdx
                                  ? {
                                      ...item,
                                      id: newCharId,
                                      expression: newExprKey ?? "default"
                                    }
                                  : item
                              )
                            );
                          }
                        })
                      }
                    />
                    <VisualAssetPicker
                      value={ch.expression}
                      options={exprOptions}
                      placeholder="표정"
                      quickCreateLabel="새 표정 바로 등록..."
                      onSelect={(nextExp) =>
                        onChange(
                          characters.map((item, j) =>
                            j === cIdx ? { ...item, expression: nextExp } : item
                          )
                        )
                      }
                      onQuickCreate={() =>
                        onOpenAssetLibrary({
                          tab: "characters",
                          focusCharacterId: ch.id,
                          onAssetCreated: (cid, exprKey) => {
                            if (cid === ch.id && exprKey) {
                              onChange(
                                characters.map((item, j) =>
                                  j === cIdx ? { ...item, expression: exprKey } : item
                                )
                              );
                            }
                          }
                        })
                      }
                    />
                    <select
                      aria-label="등장 위치"
                      title="한 위치에 최대 3명. 목록에서 아래쪽 인물일수록 앞에 섭니다. 말하는 인물만 밝게 표시됩니다."
                      value={ch.slot}
                      onChange={(e) =>
                        onChange(
                          characters.map((item, j) =>
                            j === cIdx
                              ? { ...item, slot: e.target.value as CharacterSlot }
                              : item
                          )
                        )
                      }
                    >
                      {CHARACTER_SLOTS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={`ed-icon-mini${ch.flip ? " ed-icon-active" : ""}`}
                      title="좌우 반전"
                      aria-label="좌우 반전"
                      aria-pressed={Boolean(ch.flip)}
                      onClick={() =>
                        onChange(
                          characters.map((item, j) =>
                            j === cIdx ? { ...item, flip: !item.flip || undefined } : item
                          )
                        )
                      }
                    >
                      <FlipHorizontal2 size={12} />
                    </button>
                    <button
                      type="button"
                      className="ed-icon-mini ed-icon-danger"
                      title="인물 제거"
                      onClick={() => onChange(characters.filter((_, j) => j !== cIdx))}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <AssetCopyBar
                    assetId={`${ch.id}:${ch.expression}`}
                    assetPath={exprPath}
                    kindLabel={english ? "Character" : "캐릭터"}
                    english={english}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const computedStage = useMemo(() => {
    if (!selectedNode || selectedNode.type !== "branch") return null;
    return resolveStaticStageAtNode(bundle, selectedNode.id);
  }, [bundle, selectedNode]);

  if (!selectedNode) {
    return (
      <aside className="ed-inspector">
        <div className="ed-insp-section">
          <h3 className="ed-insp-heading">프로젝트 설정</h3>
          <label className="ed-field">
            <span>프로젝트 제목</span>
            <input
              type="text"
              value={bundle.project.title}
              onChange={(e) =>
                onUpdateBundle((prev) => ({
                  ...prev,
                  project: { ...prev.project, title: e.target.value }
                }))
              }
            />
          </label>
          <label className="ed-field">
            <span>프로젝트 ID</span>
            <input
              type="text"
              value={bundle.project.id}
              onChange={(e) =>
                onUpdateBundle((prev) => ({
                  ...prev,
                  project: { ...prev.project, id: e.target.value }
                }))
              }
            />
          </label>
          <div className="ed-field">
            <span>타이틀 그림 (CG)</span>
            <VisualAssetPicker
              value={bundle.project.titleScreen?.image ?? ""}
              options={cgOptions}
              emptyOptionLabel="없음 (제목 글자만 표시)"
              placeholder="CG 선택..."
              onSelect={(id) =>
                onUpdateBundle((prev) => ({
                  ...prev,
                  project: {
                    ...prev.project,
                    titleScreen: id ? { ...prev.project.titleScreen, image: id } : undefined
                  }
                }))
              }
            />
          </div>
          <label className="ed-check">
            <input
              type="checkbox"
              checked={bundle.project.rewind.allowGameOverRetry}
              onChange={(e) =>
                onUpdateBundle((prev) => ({
                  ...prev,
                  project: {
                    ...prev.project,
                    rewind: {
                      ...prev.project.rewind,
                      allowGameOverRetry: e.target.checked
                    }
                  }
                }))
              }
            />
            <span>게임오버 시 직전 분기점 즉시 회귀 허용</span>
          </label>
          <label className="ed-check">
            <input
              type="checkbox"
              checked={bundle.project.rewind.unlockFlowchartOnFirstEnding}
              onChange={(e) =>
                onUpdateBundle((prev) => ({
                  ...prev,
                  project: {
                    ...prev.project,
                    rewind: {
                      ...prev.project.rewind,
                      unlockFlowchartOnFirstEnding: e.target.checked
                    }
                  }
                }))
              }
            />
            <span>첫 스토리 엔딩 달성 시 인게임 분기 지도 해금</span>
          </label>
        </div>

        <div className="ed-insp-section">
          <h3 className="ed-insp-heading">등록된 에셋 라이브러리</h3>
          <div className="ed-asset-summary">
            <div>캐릭터: <strong>{charIds.length}</strong>명</div>
            <div>배경(BG): <strong>{bgIds.length}</strong>종</div>
            <div>컷신 CG: <strong>{cgIds.length}</strong>종</div>
            <div>오디오: <strong>{audioIds.length}</strong>종</div>
          </div>
          <button
            type="button"
            className="ed-btn ed-btn-primary ed-btn-full"
            onClick={() => onOpenAssetLibrary({ tab: "characters" })}
          >
            <FolderKanban size={14} /> 에셋·캐릭터 라이브러리 열기
          </button>
          <p className="ed-help-text">
            캐릭터·표정·배경·CG·오디오를 라이브러리에 먼저 등록하면 모든 씬과 분기점에서
            썸네일 피커로 안전하게 선택할 수 있습니다.
          </p>
        </div>
      </aside>
    );
  }

  const updateNode = (updater: (node: GraphNode) => GraphNode) => {
    onUpdateBundle((prev) => ({
      ...prev,
      graph: {
        ...prev.graph,
        nodes: prev.graph.nodes.map((n) =>
          n.id === selectedNode.id ? updater(n) : n
        )
      }
    }));
  };

  const updateScene = (sceneRef: string, updater: (scene: SceneFile) => SceneFile) => {
    onUpdateBundle((prev) => {
      const existing = prev.scenes[sceneRef] ?? {
        schemaVersion: "0.1.0",
        id: selectedNode.id,
        beats: []
      };
      return {
        ...prev,
        scenes: {
          ...prev.scenes,
          [sceneRef]: updater(existing)
        }
      };
    });
  };

  const timelineTarget =
    timelineTargetState.nodeId === selectedNode.id ? timelineTargetState.target : "main";
  const setTimelineTarget = (target: "main" | "retry") =>
    setTimelineTargetState({ nodeId: selectedNode.id, target });

  const retrySceneRef =
    selectedNode.type === "ending" && selectedNode.onRetryFromGameOver
      ? selectedNode.onRetryFromGameOver.sceneRef
      : null;
  const retrySceneEditable = !!(retrySceneRef && bundle.scenes[retrySceneRef]);
  const activeSceneRef = preview
    ? preview.sceneRef
    : selectedNode.type === "scene" || selectedNode.type === "ending"
      ? timelineTarget === "retry" && retrySceneEditable
        ? retrySceneRef!
        : selectedNode.sceneRef
      : null;
  const activeScene = activeSceneRef ? bundle.scenes[activeSceneRef] : null;

  const addBeat = (
    kind: "vn" | "fullscreen_cg" | "panel_sequence" | "audio" | "wait",
    insertAt?: number
  ) => {
    if (!activeSceneRef) return;
    let newBeat: Beat;
    if (kind === "vn") {
      newBeat = { type: "vn", speaker: null, speakerCharacterId: null, text: "새 대사를 입력하세요." };
    } else if (kind === "fullscreen_cg") {
      newBeat = {
        type: "cutscene",
        mode: "fullscreen_cg",
        image: cgIds[0] ?? "cg_placeholder",
        transition: "fade",
        caption: "컷신 내레이션"
      };
    } else if (kind === "panel_sequence") {
      newBeat = {
        type: "cutscene",
        mode: "panel_sequence",
        transition: "shake",
        panels: [
          {
            image: cgIds[0] ?? "cg_placeholder",
            layout: "top",
            caption: "첫 번째 컷"
          }
        ]
      };
    } else if (kind === "audio") {
      newBeat = { type: "audio", sfx: audioIds[0] };
    } else {
      newBeat = { type: "wait", durationMs: 500 };
    }

    updateScene(activeSceneRef, (s) => {
      const beats = [...s.beats];
      beats.splice(insertAt ?? beats.length, 0, newBeat);
      return { ...s, beats };
    });
  };

  const moveBeat = (index: number, delta: number) => {
    if (!activeSceneRef) return;
    updateScene(activeSceneRef, (s) => {
      const target = index + delta;
      if (target < 0 || target >= s.beats.length) return s;
      const next = [...s.beats];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item!);
      return { ...s, beats: next };
    });
  };

  const removeBeat = (index: number) => {
    if (!activeSceneRef) return;
    updateScene(activeSceneRef, (s) => ({
      ...s,
      beats: s.beats.filter((_, i) => i !== index)
    }));
  };

  const patchBeat = (index: number, nextBeat: Beat) => {
    if (!activeSceneRef) return;
    updateScene(activeSceneRef, (s) => ({
      ...s,
      beats: s.beats.map((b, i) => (i === index ? nextBeat : b))
    }));
  };

  if (readOnly && selectedNode) {
    const chapter = bundle.graph.chapters?.find((ch) => ch.id === selectedNode.chapterId);
    return (
      <aside className="ed-inspector">
        <div className="ed-insp-section">
          <div className="ed-insp-top-row">
            <span className="ed-insp-id-group">
              <span className="ed-insp-id">{selectedNode.id}</span>
              <CopyButton
                text={selectedNode.id}
                label={english ? "Node ID" : "노드 ID"}
                english={english}
                size={12}
              />
            </span>
          </div>
          <h3>{english ? "External chapter · read only" : "외부 챕터 · 읽기 전용"}</h3>
          <strong>{selectedNode.title}</strong>
          <p>{chapter?.title}</p>
          <button
            className="ed-btn"
            onClick={() => selectedNode.chapterId && onNavigateChapter?.(selectedNode.chapterId)}
          >
            {english ? `Open ${chapter?.title} detail` : `${chapter?.title} 디테일로 이동`}
          </button>
        </div>
      </aside>
    );
  }

  const renderTargetOptions = () => (bundle.graph.chapters ?? []).map((chapter) => (
    <optgroup key={chapter.id} label={chapter.title}>
      {bundle.graph.nodes.filter((node) => node.chapterId === chapter.id && node.id !== selectedNode.id).map((node) => <option key={node.id} value={node.id}>{node.title} ({node.id})</option>)}
    </optgroup>
  ));

  return (
    <aside className={`ed-inspector ${preview ? "ed-inspector-preview" : ""}`}>
      {!preview && <>
      {selectedNode.chapterId && bundle.graph.nodes.some((source) => source.chapterId !== selectedNode.chapterId && outgoingTargets(source).includes(selectedNode.id)) && <div className="ed-insp-section"><h3>{english ? "Incoming from another chapter" : "다른 챕터에서 진입"}</h3>{bundle.graph.nodes.filter((source) => source.chapterId !== selectedNode.chapterId && outgoingTargets(source).includes(selectedNode.id)).map((source) => <button key={source.id} className="ed-btn ch-link" onClick={() => source.chapterId && onNavigateNode?.(source.chapterId, source.id)}>{bundle.graph.chapters?.find((ch) => ch.id === source.chapterId)?.title}: {source.title}</button>)}</div>}
      {/* Node Header */}
      <div className="ed-insp-section">
        <div className="ed-insp-top-row">
          <span className="ed-insp-id-group">
            <span className="ed-insp-id">{selectedNode.id}</span>
            <CopyButton
              text={selectedNode.id}
              label={english ? "Node ID" : "노드 ID"}
              english={english}
              size={12}
            />
          </span>
          <div className="ed-insp-top-actions">
            {bundle.graph.startNodeId !== selectedNode.id && (
              <button
                type="button"
                className="ed-btn ed-btn-xs"
                onClick={() =>
                  onUpdateBundle((prev) => ({
                    ...prev,
                    graph: { ...prev.graph, startNodeId: selectedNode.id }
                  }))
                }
                title="이 노드를 시작 노드로 설정"
              >
                <Flag size={12} /> 시작 지정
              </button>
            )}
            <button
              type="button"
              className="ed-btn ed-btn-xs ed-btn-err"
              onClick={() => onDeleteNode(selectedNode.id)}
              title="노드 삭제"
            >
              <Trash2 size={12} />
            </button>
          </div>
        </div>

        <label className="ed-field">
          <span>노드 제목</span>
          <input
            type="text"
            value={selectedNode.title}
            onChange={(e) => updateNode((n) => ({ ...n, title: e.target.value }))}
          />
        </label>

        <label className="ed-field">
          <span>챕터 / 구역 태그 (선택)</span>
          <input
            type="text"
            value={selectedNode.chapter ?? ""}
            placeholder="예: 3F, 4F, ROOF"
            onChange={(e) =>
              updateNode((n) => ({
                ...n,
                chapter: e.target.value || undefined
              }))
            }
          />
        </label>

        <label className="ed-field"><span>소속 챕터</span><select value={selectedNode.chapterId ?? ""} onChange={(e) => updateNode((n) => ({ ...n, chapterId: e.target.value }))}>{bundle.graph.chapters?.map((ch) => <option key={ch.id} value={ch.id}>{ch.title}</option>)}</select></label>

        {selectedNode.type === "scene" && (
          <label className="ed-field">
            <span>다음 노드 (nextNodeId)</span>
            <select
              value={selectedNode.nextNodeId}
              onChange={(e) =>
                updateNode((n) => ({
                  ...(n as SceneNode),
                  nextNodeId: e.target.value
                }))
              }
            >
              {renderTargetOptions()}
            </select>
          </label>
        )}

        {selectedNode.type === "ending" && (
          <>
            <div className="ed-grid-2">
              <label className="ed-field">
                <span>종료 타입</span>
                <select
                  value={selectedNode.endingType}
                  onChange={(e) =>
                    updateNode((n) => ({
                      ...(n as EndingNode),
                      endingType: e.target.value as "game_over" | "ending"
                    }))
                  }
                >
                  <option value="game_over">Game Over (함정/사망)</option>
                  <option value="ending">Story Ending (분기 지도 해금)</option>
                </select>
              </label>
              <label className="ed-field">
                <span>엔딩 코드</span>
                <input
                  type="text"
                  value={selectedNode.endingCode}
                  onChange={(e) =>
                    updateNode((n) => ({
                      ...(n as EndingNode),
                      endingCode: e.target.value
                    }))
                  }
                />
              </label>
            </div>
            {selectedNode.endingType === "game_over" && (
              <div className="ed-choice-cond-box">
                <span className="ed-field-label">
                  <RotateCcw size={11} style={{ verticalAlign: "-1px" }} /> 이 Game Over 전용 데자뷔 컷신 (우선 적용)
                </span>
                <div className="ed-grid-2">
                  <select
                    value={selectedNode.onRetryFromGameOver?.sceneRef ?? ""}
                    onChange={(e) => {
                      const ref = e.target.value;
                      updateNode((n) => ({
                        ...(n as EndingNode),
                        onRetryFromGameOver: ref
                          ? {
                              sceneRef: ref,
                              playMode:
                                (n as EndingNode).onRetryFromGameOver?.playMode ?? "once"
                            }
                          : undefined
                      }));
                    }}
                  >
                    <option value="">(없음 — 복귀 Branch 설정 사용)</option>
                    {sceneRefs.map((ref) => (
                      <option key={ref} value={ref}>
                        {ref}
                      </option>
                    ))}
                  </select>
                  <select
                    disabled={!selectedNode.onRetryFromGameOver}
                    value={selectedNode.onRetryFromGameOver?.playMode ?? "once"}
                    onChange={(e) =>
                      updateNode((n) => {
                        const en = n as EndingNode;
                        if (!en.onRetryFromGameOver) return en;
                        return {
                          ...en,
                          onRetryFromGameOver: {
                            ...en.onRetryFromGameOver,
                            playMode: e.target.value as RetryPlayMode
                          }
                        };
                      })
                    }
                  >
                    <option value="once">최초 1회만 (once)</option>
                    <option value="always">매번 재생 (always)</option>
                  </select>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Node-level Parameter Effects (all node types) */}
      {renderEffectsSection(selectedNode.effects, (nextEffects) =>
        updateNode((n) => ({ ...n, effects: nextEffects }))
      )}

      {/* Condition Node Inspector */}
      {selectedNode.type === "condition" && (
        <div className="ed-insp-section">
          <h3 className="ed-insp-heading">자동 조건 분기 (IF / ELSE IF / ELSE)</h3>
          <div className="ed-choice-editor-list">
            {selectedNode.rules.map((rule, rIdx) => (
              <div key={rule.id} className="ed-subcard">
                <div className="ed-subcard-row">
                  <span className="ed-chip">
                    {rIdx === 0 ? "IF" : `ELSE IF #${rIdx}`}
                  </span>
                  <div className="ed-beat-controls">
                    <button
                      type="button"
                      className="ed-icon-mini"
                      disabled={rIdx === 0}
                      onClick={() =>
                        updateNode((n) => {
                          const c = n as ConditionNode;
                          const next = [...c.rules];
                          const [item] = next.splice(rIdx, 1);
                          next.splice(rIdx - 1, 0, item!);
                          return { ...c, rules: next };
                        })
                      }
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      className="ed-icon-mini"
                      disabled={rIdx === selectedNode.rules.length - 1}
                      onClick={() =>
                        updateNode((n) => {
                          const c = n as ConditionNode;
                          const next = [...c.rules];
                          const [item] = next.splice(rIdx, 1);
                          next.splice(rIdx + 1, 0, item!);
                          return { ...c, rules: next };
                        })
                      }
                    >
                      <ArrowDown size={11} />
                    </button>
                    <button
                      type="button"
                      className="ed-icon-mini ed-icon-danger"
                      onClick={() =>
                        updateNode((n) => ({
                          ...(n as ConditionNode),
                          rules: (n as ConditionNode).rules.filter(
                            (item) => item.id !== rule.id
                          )
                        }))
                      }
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  value={rule.label ?? ""}
                  placeholder="룰 설명 (예: 행운 10 이상 → 지름길)"
                  onChange={(e) =>
                    updateNode((n) => ({
                      ...(n as ConditionNode),
                      rules: (n as ConditionNode).rules.map((item) =>
                        item.id === rule.id
                          ? { ...item, label: e.target.value || undefined }
                          : item
                      )
                    }))
                  }
                />
                {renderConditionListEditor(rule.conditions, (nextConds) =>
                  updateNode((n) => ({
                    ...(n as ConditionNode),
                    rules: (n as ConditionNode).rules.map((item) =>
                      item.id === rule.id ? { ...item, conditions: nextConds } : item
                    )
                  }))
                )}
                <select
                  value={rule.targetNodeId}
                  onChange={(e) =>
                    updateNode((n) => ({
                      ...(n as ConditionNode),
                      rules: (n as ConditionNode).rules.map((item) =>
                        item.id === rule.id
                          ? { ...item, targetNodeId: e.target.value }
                          : item
                      )
                    }))
                  }
                >
                  {renderTargetOptions()}
                </select>
              </div>
            ))}
            <button
              type="button"
              className="ed-btn ed-btn-full"
              onClick={() => {
                const defaultTarget =
                  bundle.graph.nodes.find((n) => n.id !== selectedNode.id)?.id ??
                  selectedNode.id;
                const firstVar = varIds[0];
                const newRuleId = `r_${Date.now().toString(36).slice(-4)}`;
                updateNode((n) => ({
                  ...(n as ConditionNode),
                  rules: [
                    ...(n as ConditionNode).rules,
                    {
                      id: newRuleId,
                      label: "새 조건 룰",
                      conditions: firstVar
                        ? [{ variableId: firstVar, op: ">=", value: 10 }]
                        : [],
                      targetNodeId: defaultTarget
                    }
                  ]
                }));
              }}
            >
              <Plus size={13} /> 조건 룰 추가 (출력 포트 자동 생성)
            </button>
          </div>

          <label className="ed-field">
            <span>ELSE — 기본 경로 (필수)</span>
            <select
              value={selectedNode.defaultTargetNodeId}
              onChange={(e) =>
                updateNode((n) => ({
                  ...(n as ConditionNode),
                  defaultTargetNodeId: e.target.value
                }))
              }
            >
              {renderTargetOptions()}
            </select>
          </label>
        </div>
      )}

      </>}

      {/* Branch Inspector */}
      {selectedNode.type === "branch" && (
        <>
          <div className="ed-insp-section">
            <h3 className="ed-insp-heading">분기 질문 & 선택지</h3>
            <label className="ed-field">
              <span>질문 프롬프트</span>
              <textarea
                rows={2}
                value={selectedNode.prompt}
                onChange={(e) =>
                  updateNode((n) => ({
                    ...(n as BranchNode),
                    prompt: e.target.value
                  }))
                }
              />
            </label>

            <div className="ed-choice-editor-list">
              {selectedNode.choices.map((choice, idx) => (
                <div key={choice.id} className="ed-subcard">
                  <div className="ed-subcard-row">
                    <span className="ed-chip">선택지 {idx + 1}</span>
                    <button
                      type="button"
                      className="ed-icon-mini"
                      onClick={() =>
                        updateNode((n) => ({
                          ...(n as BranchNode),
                          choices: (n as BranchNode).choices.filter(
                            (c) => c.id !== choice.id
                          )
                        }))
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={choice.text}
                    onChange={(e) =>
                      updateNode((n) => ({
                        ...(n as BranchNode),
                        choices: (n as BranchNode).choices.map((c) =>
                          c.id === choice.id ? { ...c, text: e.target.value } : c
                        )
                      }))
                    }
                  />
                  <select
                    value={choice.targetNodeId}
                    onChange={(e) =>
                      updateNode((n) => ({
                        ...(n as BranchNode),
                        choices: (n as BranchNode).choices.map((c) =>
                          c.id === choice.id
                            ? { ...c, targetNodeId: e.target.value }
                            : c
                        )
                      }))
                    }
                  >
                    {renderTargetOptions()}
                  </select>

                  {/* v0.2 Conditional Choice Exposure */}
                  <div className="ed-choice-cond-box">
                    <span className="ed-field-label">
                      노출 조건 ({choice.conditions?.length ?? 0}개 · 비우면 항상 표시)
                    </span>
                    {renderConditionListEditor(choice.conditions ?? [], (nextConds) =>
                      updateNode((n) => ({
                        ...(n as BranchNode),
                        choices: (n as BranchNode).choices.map((c) =>
                          c.id === choice.id
                            ? {
                                ...c,
                                conditions: nextConds.length > 0 ? nextConds : undefined
                              }
                            : c
                        )
                      }))
                    )}
                    {choice.conditions && choice.conditions.length > 0 && (
                      <div className="ed-grid-2">
                        <select
                          value={choice.whenLocked ?? "hide"}
                          onChange={(e) =>
                            updateNode((n) => ({
                              ...(n as BranchNode),
                              choices: (n as BranchNode).choices.map((c) =>
                                c.id === choice.id
                                  ? {
                                      ...c,
                                      whenLocked: e.target.value as ChoiceLockedMode
                                    }
                                  : c
                              )
                            }))
                          }
                        >
                          <option value="hide">미충족 시 숨기기 (hide)</option>
                          <option value="show_locked">잠금 표시 (show_locked)</option>
                        </select>
                        {(choice.whenLocked ?? "hide") === "show_locked" && (
                          <input
                            type="text"
                            value={choice.lockedHint ?? ""}
                            placeholder="잠금 힌트 (예: 행운 10 필요)"
                            onChange={(e) =>
                              updateNode((n) => ({
                                ...(n as BranchNode),
                                choices: (n as BranchNode).choices.map((c) =>
                                  c.id === choice.id
                                    ? {
                                        ...c,
                                        lockedHint: e.target.value || undefined
                                      }
                                    : c
                                )
                              }))
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="ed-btn ed-btn-full"
                onClick={() => {
                  const defaultTarget =
                    bundle.graph.nodes.find((n) => n.id !== selectedNode.id)?.id ??
                    selectedNode.id;
                  const newId = `c_${Date.now().toString(36).slice(-4)}`;
                  updateNode((n) => ({
                    ...(n as BranchNode),
                    choices: [
                      ...(n as BranchNode).choices,
                      { id: newId, text: "새 선택지", targetNodeId: defaultTarget }
                    ]
                  }));
                }}
              >
                <Plus size={13} /> 선택지 추가 (출력 포트 자동 생성)
              </button>
            </div>
          </div>

          {/* v0.2 Retry-Only Cutscene (Deja-Vu) */}
          <div className="ed-insp-section">
            <h3 className="ed-insp-heading">
              <RotateCcw size={13} style={{ verticalAlign: "-2px" }} /> 재시도 전용 컷신 (Deja-Vu)
            </h3>
            <p className="ed-help-text">
              Game Over 후 [직전 분기점으로 돌아가기]로 복귀할 때만 재생되는 컷신입니다.
            </p>
            <div className="ed-grid-2">
              <label className="ed-field-sm">
                <span>재시도 컷신 씬</span>
                <select
                  value={selectedNode.onRetryFromGameOver?.sceneRef ?? ""}
                  onChange={(e) => {
                    const ref = e.target.value;
                    updateNode((n) => ({
                      ...(n as BranchNode),
                      onRetryFromGameOver: ref
                        ? {
                            sceneRef: ref,
                            playMode:
                              (n as BranchNode).onRetryFromGameOver?.playMode ?? "once"
                          }
                        : undefined
                    }));
                  }}
                >
                  <option value="">(사용 안 함)</option>
                  {sceneRefs.map((ref) => (
                    <option key={ref} value={ref}>
                      {ref}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ed-field-sm">
                <span>재생 빈도</span>
                <select
                  disabled={!selectedNode.onRetryFromGameOver}
                  value={selectedNode.onRetryFromGameOver?.playMode ?? "once"}
                  onChange={(e) =>
                    updateNode((n) => {
                      const b = n as BranchNode;
                      if (!b.onRetryFromGameOver) return b;
                      return {
                        ...b,
                        onRetryFromGameOver: {
                          ...b.onRetryFromGameOver,
                          playMode: e.target.value as RetryPlayMode
                        }
                      };
                    })
                  }
                >
                  <option value="once">최초 1회만 (once)</option>
                  <option value="always">매번 재생 (always)</option>
                </select>
              </label>
            </div>
            {!selectedNode.onRetryFromGameOver && (
              <button
                type="button"
                className="ed-btn ed-btn-xs ed-btn-full"
                onClick={() => {
                  const sceneId = `retry_${selectedNode.id}`;
                  const sceneRef = `scenes/${sceneId}.json`;
                  onUpdateBundle((prev) => ({
                    ...prev,
                    scenes: prev.scenes[sceneRef]
                      ? prev.scenes
                      : {
                          ...prev.scenes,
                          [sceneRef]: {
                            schemaVersion: "0.2.0",
                            id: sceneId,
                            beats: [
                              {
                                type: "vn",
                                speaker: null,
                                text: "어… 방금 정말 위험했던 것 같은데?"
                              }
                            ]
                          }
                        },
                    graph: {
                      ...prev.graph,
                      nodes: prev.graph.nodes.map((n) =>
                        n.id === selectedNode.id
                          ? {
                              ...(n as BranchNode),
                              onRetryFromGameOver: { sceneRef, playMode: "once" }
                            }
                          : n
                      )
                    }
                  }));
                }}
              >
                <Plus size={12} /> 재시도 전용 컷신 씬 즉시 생성
              </button>
            )}
            {selectedNode.onRetryFromGameOver &&
              bundle.scenes[selectedNode.onRetryFromGameOver.sceneRef] && (
                <div className="ed-retry-inline-edit">
                  <span className="ed-field-label">
                    첫 번째 대사 빠른 편집 ({selectedNode.onRetryFromGameOver.sceneRef})
                  </span>
                   {(() => {
                     const retryRef = selectedNode.onRetryFromGameOver!.sceneRef;
                     const retryScene = bundle.scenes[retryRef]!;
                     const firstBeat = retryScene.beats[0];
                     if (!firstBeat || firstBeat.type !== "vn") return null;
                     return (
                       <textarea
                         rows={2}
                         value={firstBeat.text}
                         onChange={(e) =>
                           updateScene(retryRef, (s) => ({
                             ...s,
                             beats: s.beats.map((b, i) =>
                               i === 0 && b.type === "vn"
                                 ? { ...b, text: e.target.value }
                                 : b
                             )
                           }))
                         }
                       />
                     );
                   })()}
                   {!preview && (
                     <button
                       type="button"
                       className="ed-btn ed-btn-xs ed-btn-full"
                       onClick={() => setTimelineTarget("retry")}
                     >
                       <RotateCcw size={12} /> 타임라인에서 이 재시도 씬 전체 편집
                     </button>
                   )}
                 </div>
               )}
           </div>

          <div className="ed-insp-section">
            <h3 className="ed-insp-heading">Stage Snapshot (자동 상속 + 오버라이드)</h3>
            {computedStage && (() => {
              const computedBgPath = computedStage.bg
                ? getImageAssetPath(bundle.project.assets.backgrounds[computedStage.bg])
                : null;
              const computedBgFile = getAssetFileName(computedBgPath);
              const computedBgmPath = getAudioFirstPath(computedStage.bgm);
              const computedBgmFile = getAssetFileName(computedBgmPath);
              return (
                <div className="ed-snapshot-preview">
                  <div className="ed-snapshot-row">
                    <span>자동 계산 배경:</span>
                    {computedStage.bg ? (
                      <span className="ed-snapshot-tokens">
                        <span className="ed-snapshot-token">
                          <code>{computedStage.bg}</code>
                          <CopyButton
                            text={computedStage.bg}
                            label={english ? "Background ID" : "배경 ID"}
                            english={english}
                            size={11}
                            compact
                          />
                        </span>
                        {computedBgFile && computedBgFile !== computedStage.bg && (
                          <span className="ed-snapshot-token" title={computedBgPath ?? computedBgFile}>
                            <code>{computedBgFile}</code>
                            <CopyButton
                              text={computedBgFile}
                              label={english ? "Background filename" : "배경 파일명"}
                              english={english}
                              size={11}
                              compact
                            />
                          </span>
                        )}
                      </span>
                    ) : (
                      <code>(없음)</code>
                    )}
                  </div>
                  <div className="ed-snapshot-row">
                    <span>자동 계산 BGM:</span>
                    {computedStage.bgm ? (
                      <span className="ed-snapshot-tokens">
                        <span className="ed-snapshot-token">
                          <code>{computedStage.bgm}</code>
                          <CopyButton
                            text={computedStage.bgm}
                            label="BGM ID"
                            english={english}
                            size={11}
                            compact
                          />
                        </span>
                        {computedBgmFile && computedBgmFile !== computedStage.bgm && (
                          <span className="ed-snapshot-token" title={computedBgmPath ?? computedBgmFile}>
                            <code>{computedBgmFile}</code>
                            <CopyButton
                              text={computedBgmFile}
                              label={english ? "BGM filename" : "BGM 파일명"}
                              english={english}
                              size={11}
                              compact
                            />
                          </span>
                        )}
                      </span>
                    ) : (
                      <code>(없음)</code>
                    )}
                  </div>
                  <div className="ed-snapshot-row">
                    <span>캐릭터:</span>
                    {computedStage.characters.length > 0 ? (
                      <span className="ed-snapshot-tokens">
                        {computedStage.characters.map((c, idx) => {
                          const charKey = `${c.id}:${c.expression}`;
                          const charPath = getCharacterExpressionPath(c.id, c.expression);
                          const charFile = getAssetFileName(charPath);
                          return (
                            <React.Fragment key={`${charKey}-${idx}`}>
                              <span className="ed-snapshot-token">
                                <code>{charKey}</code>
                                <CopyButton
                                  text={charKey}
                                  label={english ? "Character ID" : "캐릭터 ID"}
                                  english={english}
                                  size={11}
                                  compact
                                />
                              </span>
                              {charFile && charFile !== charKey && (
                                <span className="ed-snapshot-token" title={charPath ?? charFile}>
                                  <code>{charFile}</code>
                                  <CopyButton
                                    text={charFile}
                                    label={english ? "Character filename" : "캐릭터 파일명"}
                                    english={english}
                                    size={11}
                                    compact
                                  />
                                </span>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </span>
                    ) : (
                      <code>(없음)</code>
                    )}
                  </div>
                </div>
              );
            })()}
            <div className="ed-grid-2">
              <div className="ed-field">
                <span>배경 오버라이드</span>
                <VisualAssetPicker
                  value={selectedNode.stageSnapshot?.bg ?? ""}
                  options={bgOptions}
                  emptyOptionLabel="(선행 씬 자동 상속)"
                  enableTagFilter={true}
                  quickCreateLabel="새 배경 바로 등록..."
                  onSelect={(val) =>
                    updateNode((n) => {
                      const b = n as BranchNode;
                      return {
                        ...b,
                        stageSnapshot: { ...b.stageSnapshot, bg: val || undefined }
                      };
                    })
                  }
                  onQuickCreate={() =>
                    onOpenAssetLibrary({
                      tab: "backgrounds",
                      onAssetCreated: (newBgId) =>
                        updateNode((n) => {
                          const b = n as BranchNode;
                          return {
                            ...b,
                            stageSnapshot: { ...b.stageSnapshot, bg: newBgId }
                          };
                        })
                    })
                  }
                />
                {selectedNode.stageSnapshot?.bg && (
                  <AssetCopyBar
                    assetId={selectedNode.stageSnapshot.bg}
                    assetPath={getImageAssetPath(
                      bundle.project.assets.backgrounds[selectedNode.stageSnapshot.bg]
                    )}
                    kindLabel={english ? "Background" : "배경"}
                    english={english}
                  />
                )}
              </div>
              <div className="ed-field">
                <span>BGM 오버라이드</span>
                <select
                  aria-label="BGM 오버라이드"
                  value={
                    selectedNode.stageSnapshot?.bgm === null
                      ? "__STOP__"
                      : selectedNode.stageSnapshot?.bgm ?? ""
                  }
                  onChange={(e) =>
                    updateNode((n) => {
                      const b = n as BranchNode;
                      const val = e.target.value;
                      const bgm =
                        val === "" ? undefined : val === "__STOP__" ? null : val;
                      return {
                        ...b,
                        stageSnapshot: { ...b.stageSnapshot, bgm }
                      };
                    })
                  }
                >
                  <option value="">(자동 상속)</option>
                  <option value="__STOP__">(BGM 정지)</option>
                  {audioIds.map((id) => (
                    <option key={id} value={id}>
                      {renderAudioOptionLabel(id)}
                    </option>
                  ))}
                </select>
                {typeof selectedNode.stageSnapshot?.bgm === "string" &&
                  selectedNode.stageSnapshot.bgm.length > 0 && (
                    <AssetCopyBar
                      assetId={selectedNode.stageSnapshot.bgm}
                      assetPath={getAudioFirstPath(selectedNode.stageSnapshot.bgm)}
                      kindLabel="BGM"
                      english={english}
                    />
                  )}
              </div>
            </div>
            {renderCharacterEditor(
              selectedNode.stageSnapshot?.characters,
              (nextChars) =>
                updateNode((n) => {
                  const b = n as BranchNode;
                  return {
                    ...b,
                    stageSnapshot: { ...b.stageSnapshot, characters: nextChars }
                  };
                }),
              "자동 상속"
            )}
          </div>
        </>
      )}

      {/* Scene / Ending Beat Timeline Editor */}
      {activeSceneRef && activeScene && (
        <div className="ed-insp-section">
          <div className="ed-insp-top-row">
            <h3 className="ed-insp-heading">
              씬 타임라인 ({activeScene.beats.length} beats)
            </h3>
            <span className="ed-scene-ref-group">
              <span className="ed-scene-ref">{activeSceneRef}</span>
              <CopyButton
                text={activeSceneRef}
                label={english ? "Scene file" : "씬 파일"}
                english={english}
                size={11}
                compact
              />
            </span>
          </div>
          {retrySceneEditable && !preview && (
            <div className="ed-retry-timeline-switch">
              <button
                type="button"
                className={`ed-btn ed-btn-xs ${timelineTarget === "main" ? "ed-btn-active" : ""}`}
                onClick={() => setTimelineTarget("main")}
              >
                본편 씬
              </button>
              <button
                type="button"
                className={`ed-btn ed-btn-xs ed-btn-gameover ${
                  timelineTarget === "retry" ? "ed-btn-active" : ""
                }`}
                onClick={() => setTimelineTarget("retry")}
              >
                <RotateCcw size={12} /> 재시도 씬
              </button>
            </div>
          )}

          <div className="ed-beat-add-bar">
            <button type="button" className="ed-btn ed-btn-xs" onClick={() => addBeat("vn")}>
              <MessageSquare size={12} /> + VN
            </button>
            <button type="button" className="ed-btn ed-btn-xs" onClick={() => addBeat("fullscreen_cg")}>
              <ImageIcon size={12} /> + CG
            </button>
            <button type="button" className="ed-btn ed-btn-xs" onClick={() => addBeat("panel_sequence")}>
              <Layers size={12} /> + 패널
            </button>
            <button type="button" className="ed-btn ed-btn-xs" onClick={() => addBeat("audio")}>
              <Volume2 size={12} /> + 오디오
            </button>
            <button type="button" className="ed-btn ed-btn-xs" onClick={() => addBeat("wait")}>
              <Clock size={12} /> + 대기
            </button>
          </div>

          <div className="ed-beat-list" ref={beatListRef}>
            {activeScene.beats.map((beat, idx) => (
              <div
                key={idx}
                className={`ed-subcard ed-beat-card ${
                  preview?.beatIndex === idx ? "ed-beat-card-current" : ""
                }`}
              >
                <div className="ed-subcard-row">
                  <span className="ed-chip">
                    #{idx + 1}{" "}
                    {beat.type === "cutscene" ? `CUTSCENE · ${beat.mode}` : beat.type.toUpperCase()}
                  </span>
                  <div className="ed-beat-controls">
                    <select
                      className="ed-beat-insert"
                      value=""
                      title="이 비트 앞/뒤에 삽입"
                      aria-label={`#${idx + 1} 비트 앞/뒤에 삽입`}
                      onChange={(e) => {
                        const [pos, kind] = e.target.value.split(":") as [
                          "before" | "after",
                          Parameters<typeof addBeat>[0]
                        ];
                        addBeat(kind, pos === "before" ? idx : idx + 1);
                      }}
                    >
                      <option value="" disabled>+ 삽입</option>
                      {(["before", "after"] as const).map((pos) => (
                        <optgroup key={pos} label={pos === "before" ? "앞에 삽입" : "뒤에 삽입"}>
                          <option value={`${pos}:vn`}>VN</option>
                          <option value={`${pos}:fullscreen_cg`}>CG</option>
                          <option value={`${pos}:panel_sequence`}>패널</option>
                          <option value={`${pos}:audio`}>오디오</option>
                          <option value={`${pos}:wait`}>대기</option>
                        </optgroup>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="ed-icon-mini"
                      disabled={idx === 0}
                      onClick={() => moveBeat(idx, -1)}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="ed-icon-mini"
                      disabled={idx === activeScene.beats.length - 1}
                      onClick={() => moveBeat(idx, 1)}
                    >
                      <ArrowDown size={12} />
                    </button>
                    <button
                      type="button"
                      className="ed-icon-mini ed-icon-danger"
                      onClick={() => removeBeat(idx)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {beat.type === "vn" && (() => {
                  const matchedCharId =
                    beat.speakerCharacterId &&
                    bundle.project.assets.characters[beat.speakerCharacterId]
                      ? beat.speakerCharacterId
                      : beat.speaker
                      ? charIds.find(
                          (cid) => bundle.project.assets.characters[cid]?.name === beat.speaker
                        ) ?? null
                      : null;

                  const speakerMode =
                    !beat.speaker && !beat.speakerCharacterId
                      ? "__NONE__"
                      : matchedCharId
                      ? `char:${matchedCharId}`
                      : "__CUSTOM__";

                  const bgPath = beat.bg
                    ? getImageAssetPath(bundle.project.assets.backgrounds[beat.bg])
                    : null;

                  return (
                    <>
                      <div className="ed-grid-2">
                        <label className="ed-field-sm">
                          <span>화자 (Speaker)</span>
                          <select
                            value={speakerMode}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "__NONE__") {
                                patchBeat(idx, {
                                  ...beat,
                                  speaker: null,
                                  speakerCharacterId: null
                                });
                              } else if (val === "__CUSTOM__") {
                                patchBeat(idx, {
                                  ...beat,
                                  speakerCharacterId: null,
                                  speaker:
                                    beat.speaker && !matchedCharId ? beat.speaker : "???"
                                });
                              } else if (val.startsWith("char:")) {
                                const cid = val.slice("char:".length);
                                const c = bundle.project.assets.characters[cid];
                                patchBeat(idx, {
                                  ...beat,
                                  speakerCharacterId: cid,
                                  speaker: c?.name ?? cid
                                });
                              }
                            }}
                          >
                            <option value="__NONE__">내레이션 (화자 없음)</option>
                            {charIds.map((cid) => (
                              <option key={cid} value={`char:${cid}`}>
                                ● {bundle.project.assets.characters[cid]?.name ?? cid}
                              </option>
                            ))}
                            <option value="__CUSTOM__">직접 입력 (???, 비상방송 등)</option>
                          </select>
                        </label>
                        <div className="ed-field-sm">
                          <span>배경 변경</span>
                          <VisualAssetPicker
                            value={beat.bg ?? ""}
                            options={bgOptions}
                            emptyOptionLabel="(유지)"
                            enableTagFilter={true}
                            quickCreateLabel="새 배경 바로 등록..."
                            onSelect={(val) =>
                              patchBeat(idx, {
                                ...beat,
                                bg: val || undefined
                              })
                            }
                            onQuickCreate={() =>
                              onOpenAssetLibrary({
                                tab: "backgrounds",
                                onAssetCreated: (newBgId) =>
                                  patchBeat(idx, { ...beat, bg: newBgId })
                              })
                            }
                          />
                        </div>
                      </div>

                      {speakerMode === "__CUSTOM__" && (
                        <label className="ed-field-sm">
                          <span>직접 입력 화자명</span>
                          <input
                            type="text"
                            value={beat.speaker ?? ""}
                            placeholder="예: ???, 비상방송"
                            onChange={(e) =>
                              patchBeat(idx, {
                                ...beat,
                                speakerCharacterId: null,
                                speaker: e.target.value || null
                              })
                            }
                          />
                        </label>
                      )}

                      {bgPath && (
                        <img
                          className="ed-asset-thumb"
                          src={resolveAssetUrl(bgPath)}
                          alt={beat.bg ?? ""}
                        />
                      )}
                      {beat.bg && (
                        <AssetCopyBar
                          assetId={beat.bg}
                          assetPath={bgPath}
                          kindLabel={english ? "Background" : "배경"}
                          english={english}
                        />
                      )}

                      {renderCharacterEditor(
                        beat.clearCharacters ? [] : beat.characters,
                        (nextChars) =>
                          patchBeat(idx, {
                            ...beat,
                            clearCharacters:
                              nextChars !== undefined && nextChars.length === 0
                                ? true
                                : undefined,
                            characters:
                              nextChars !== undefined && nextChars.length > 0
                                ? nextChars
                                : undefined
                          }),
                        "이전 비트 유지"
                      )}

                      <label className="ed-check">
                        <input
                          type="checkbox"
                          checked={Boolean(beat.clearCharacters)}
                          onChange={(e) =>
                            patchBeat(idx, {
                              ...beat,
                              clearCharacters: e.target.checked ? true : undefined,
                              characters: e.target.checked ? undefined : beat.characters
                            })
                          }
                        />
                        <span>모든 등장 인물 퇴장 (clearCharacters)</span>
                      </label>

                      <label className="ed-field-sm">
                        <span>대사</span>
                        <textarea
                          rows={2}
                          value={beat.text}
                          onChange={(e) =>
                            patchBeat(idx, { ...beat, text: e.target.value })
                          }
                        />
                      </label>
                    </>
                  );
                })()}

                {beat.type === "cutscene" && beat.mode === "fullscreen_cg" && (() => {
                  const cgPath = getImageAssetPath(
                    bundle.project.assets.cutscenes[beat.image]
                  );
                  return (
                    <>
                      <div className="ed-grid-2">
                        <div className="ed-field-sm">
                          <span>CG 이미지</span>
                          <VisualAssetPicker
                            value={beat.image}
                            options={cgOptions}
                            placeholder="CG 선택"
                            quickCreateLabel="새 컷신 CG 바로 등록..."
                            onSelect={(val) =>
                              patchBeat(idx, { ...beat, image: val })
                            }
                            onQuickCreate={() =>
                              onOpenAssetLibrary({
                                tab: "cutscenes",
                                onAssetCreated: (newCgId) =>
                                  patchBeat(idx, { ...beat, image: newCgId })
                              })
                            }
                          />
                        </div>
                        <label className="ed-field-sm">
                          <span>전환 효과</span>
                          <select
                            value={beat.transition ?? "fade"}
                            onChange={(e) =>
                              patchBeat(idx, {
                                ...beat,
                                transition: e.target.value as TransitionType
                              })
                            }
                          >
                            {TRANSITIONS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      {cgPath && (
                        <img
                          className="ed-asset-thumb"
                          src={resolveAssetUrl(cgPath)}
                          alt={beat.image}
                        />
                      )}
                      {beat.image && (
                        <AssetCopyBar
                          assetId={beat.image}
                          assetPath={cgPath}
                          kindLabel={english ? "Cutscene CG" : "컷신 CG"}
                          english={english}
                        />
                      )}
                      <label className="ed-field-sm">
                        <span>캡션</span>
                        <textarea
                          rows={2}
                          value={beat.caption ?? ""}
                          onChange={(e) =>
                            patchBeat(idx, { ...beat, caption: e.target.value })
                          }
                        />
                      </label>
                    </>
                  );
                })()}

                {beat.type === "cutscene" && beat.mode === "panel_sequence" && (
                  <>
                    <label className="ed-field-sm">
                      <span>전환 효과</span>
                      <select
                        value={beat.transition ?? "fade"}
                        onChange={(e) =>
                          patchBeat(idx, {
                            ...beat,
                            transition: e.target.value as TransitionType
                          })
                        }
                      >
                        {TRANSITIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ed-panel-sublist">
                      {beat.panels.map((p, pIdx) => {
                        const panelPath = getImageAssetPath(
                          bundle.project.assets.cutscenes[p.image]
                        );
                        return (
                          <div key={pIdx} className="ed-panel-item">
                            <div className="ed-panel-item-head">
                              <VisualAssetPicker
                                value={p.image}
                                options={cgOptions}
                                placeholder="패널 CG"
                                quickCreateLabel="새 컷신 CG 바로 등록..."
                                onSelect={(val) =>
                                  patchBeat(idx, {
                                    ...beat,
                                    panels: beat.panels.map((item, j) =>
                                      j === pIdx ? { ...item, image: val } : item
                                    )
                                  })
                                }
                                onQuickCreate={() =>
                                  onOpenAssetLibrary({
                                    tab: "cutscenes",
                                    onAssetCreated: (newCgId) =>
                                      patchBeat(idx, {
                                        ...beat,
                                        panels: beat.panels.map((item, j) =>
                                          j === pIdx ? { ...item, image: newCgId } : item
                                        )
                                      })
                                  })
                                }
                              />
                              <select
                                value={p.layout}
                                onChange={(e) =>
                                  patchBeat(idx, {
                                    ...beat,
                                    panels: beat.panels.map((item, j) =>
                                      j === pIdx
                                        ? { ...item, layout: e.target.value as PanelLayout }
                                        : item
                                    )
                                  })
                                }
                              >
                                {PANEL_LAYOUTS.map((l) => (
                                  <option key={l.value} value={l.value}>
                                    {l.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="ed-icon-mini ed-icon-danger"
                                disabled={beat.panels.length <= 1}
                                title="패널 삭제"
                                onClick={() =>
                                  patchBeat(idx, {
                                    ...beat,
                                    panels: beat.panels.filter((_, j) => j !== pIdx)
                                  })
                                }
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                            {p.image && (
                              <AssetCopyBar
                                assetId={p.image}
                                assetPath={panelPath}
                                kindLabel={english ? "Cutscene panel" : "컷신 패널"}
                                english={english}
                              />
                            )}
                            <input
                              type="text"
                              value={p.caption ?? ""}
                              placeholder="패널 캡션"
                              onChange={(e) =>
                                patchBeat(idx, {
                                  ...beat,
                                  panels: beat.panels.map((item, j) =>
                                    j === pIdx ? { ...item, caption: e.target.value } : item
                                  )
                                })
                              }
                            />
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        className="ed-btn ed-btn-xs"
                        onClick={() =>
                          patchBeat(idx, {
                            ...beat,
                            panels: [
                              ...beat.panels,
                              {
                                image: cgIds[0] ?? "cg_placeholder",
                                layout: "bottom",
                                caption: "새 패널"
                              }
                            ]
                          })
                        }
                      >
                        <Plus size={12} /> 패널 추가
                      </button>
                    </div>
                  </>
                )}

                {beat.type === "audio" && (
                  <div className="ed-grid-2">
                    <div className="ed-field-sm">
                      <span>BGM</span>
                      <select
                        aria-label="BGM"
                        value={beat.bgm ?? ""}
                        onChange={(e) =>
                          patchBeat(idx, {
                            ...beat,
                            bgm: e.target.value || undefined
                          })
                        }
                      >
                        <option value="">(유지)</option>
                        {audioIds.map((id) => (
                          <option key={id} value={id}>
                            {renderAudioOptionLabel(id)}
                          </option>
                        ))}
                      </select>
                      {beat.bgm && (
                        <AssetCopyBar
                          assetId={beat.bgm}
                          assetPath={getAudioFirstPath(beat.bgm)}
                          kindLabel="BGM"
                          english={english}
                        />
                      )}
                    </div>
                    <div className="ed-field-sm">
                      <span>SFX</span>
                      <select
                        aria-label="SFX"
                        value={beat.sfx ?? ""}
                        onChange={(e) =>
                          patchBeat(idx, {
                            ...beat,
                            sfx: e.target.value || undefined
                          })
                        }
                      >
                        <option value="">(없음)</option>
                        {audioIds.map((id) => (
                          <option key={id} value={id}>
                            {renderAudioOptionLabel(id)}
                          </option>
                        ))}
                      </select>
                      {beat.sfx && (
                        <AssetCopyBar
                          assetId={beat.sfx}
                          assetPath={getAudioFirstPath(beat.sfx)}
                          kindLabel="SFX"
                          english={english}
                        />
                      )}
                    </div>
                  </div>
                )}

                {beat.type === "wait" && (
                  <label className="ed-field-sm">
                    <span>대기 시간 (ms)</span>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      value={beat.durationMs}
                      onChange={(e) =>
                        patchBeat(idx, {
                          ...beat,
                          durationMs: Math.max(0, Number(e.target.value) || 0)
                        })
                      }
                    />
                  </label>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};
