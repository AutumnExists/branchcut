import React, { useMemo } from "react";
import {
  getAudioAssetKind,
  getAudioAssetLabel,
  getCharacterDefaultExpressionKey,
  getImageAssetLabel,
  getImageAssetPath,
  getImageAssetTags,
  resolveStaticStageAtNode,
  type Beat,
  type BranchNode,
  type CharacterPlacement,
  type CharacterSlot,
  type EndingNode,
  type GraphNode,
  type PanelLayout,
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
  FolderKanban
} from "lucide-react";
import {
  VisualAssetPicker,
  type VisualAssetOption
} from "./VisualAssetPicker.js";
import type { AssetLibraryOpenRequest } from "./AssetLibraryModal.js";

export interface InspectorProps {
  bundle: StoryBundle;
  selectedNodeId: string | null;
  resolveAssetUrl: (rel: string) => string;
  onUpdateBundle: (updater: (prev: StoryBundle) => StoryBundle) => void;
  onDeleteNode: (nodeId: string) => void;
  onOpenAssetLibrary: (req: AssetLibraryOpenRequest) => void;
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

export const Inspector: React.FC<InspectorProps> = ({
  bundle,
  selectedNodeId,
  resolveAssetUrl,
  onUpdateBundle,
  onDeleteNode,
  onOpenAssetLibrary
}) => {
  const selectedNode: GraphNode | null = useMemo(
    () => bundle.graph.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [bundle.graph.nodes, selectedNodeId]
  );

  const bgIds = Object.keys(bundle.project.assets.backgrounds);
  const cgIds = Object.keys(bundle.project.assets.cutscenes);
  const audioIds = Object.keys(bundle.project.assets.audio);
  const charIds = Object.keys(bundle.project.assets.characters);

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
              return (
                <div key={cIdx} className="ed-char-row-v2">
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
                    className="ed-icon-mini ed-icon-danger"
                    title="인물 제거"
                    onClick={() => onChange(characters.filter((_, j) => j !== cIdx))}
                  >
                    <Trash2 size={12} />
                  </button>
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

  const activeSceneRef =
    selectedNode.type === "scene" || selectedNode.type === "ending"
      ? selectedNode.sceneRef
      : null;
  const activeScene = activeSceneRef ? bundle.scenes[activeSceneRef] : null;

  const addBeat = (kind: "vn" | "fullscreen_cg" | "panel_sequence" | "audio" | "wait") => {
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

    updateScene(activeSceneRef, (s) => ({ ...s, beats: [...s.beats, newBeat] }));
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

  return (
    <aside className="ed-inspector">
      {/* Node Header */}
      <div className="ed-insp-section">
        <div className="ed-insp-top-row">
          <span className="ed-insp-id">{selectedNode.id}</span>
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
              {bundle.graph.nodes
                .filter((n) => n.id !== selectedNode.id)
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title} ({n.id})
                  </option>
                ))}
            </select>
          </label>
        )}

        {selectedNode.type === "ending" && (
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
        )}
      </div>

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
                    {bundle.graph.nodes
                      .filter((n) => n.id !== selectedNode.id)
                      .map((n) => (
                        <option key={n.id} value={n.id}>
                          → {n.title} ({n.id})
                        </option>
                      ))}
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

          <div className="ed-insp-section">
            <h3 className="ed-insp-heading">Stage Snapshot (자동 상속 + 오버라이드)</h3>
            {computedStage && (
              <div className="ed-snapshot-preview">
                <div>자동 계산 배경: <code>{computedStage.bg ?? "(없음)"}</code></div>
                <div>자동 계산 BGM: <code>{computedStage.bgm ?? "(없음)"}</code></div>
                <div>
                  캐릭터:{" "}
                  <code>
                    {computedStage.characters.length > 0
                      ? computedStage.characters.map((c) => `${c.id}:${c.expression}`).join(", ")
                      : "(없음)"}
                  </code>
                </div>
              </div>
            )}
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
              </div>
              <label className="ed-field">
                <span>BGM 오버라이드</span>
                <select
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
              </label>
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
            <span className="ed-scene-ref">{activeSceneRef}</span>
          </div>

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

          <div className="ed-beat-list">
            {activeScene.beats.map((beat, idx) => (
              <div key={idx} className="ed-subcard ed-beat-card">
                <div className="ed-subcard-row">
                  <span className="ed-chip">
                    #{idx + 1}{" "}
                    {beat.type === "cutscene" ? `CUTSCENE · ${beat.mode}` : beat.type.toUpperCase()}
                  </span>
                  <div className="ed-beat-controls">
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
                      {beat.panels.map((p, pIdx) => (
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
                      ))}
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
                    <label className="ed-field-sm">
                      <span>BGM</span>
                      <select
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
                    </label>
                    <label className="ed-field-sm">
                      <span>SFX</span>
                      <select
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
                    </label>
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
