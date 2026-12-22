import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  EXPRESSION_PRESETS,
  findAssetUsages,
  findUnusedAssets,
  findUnusedVariables,
  findVariableUsages,
  getAudioAssetKind,
  getAudioAssetLabel,
  getAudioAssetSources,
  getCharacterDefaultExpressionKey,
  getDistinctUsageNodes,
  getImageAssetLabel,
  getImageAssetPath,
  getImageAssetTags,
  matchExpressionPresetFromFilename,
  removeAssetSafe,
  removeVariableSafe,
  renameAssetId,
  renameVariableId,
  sanitizeAssetSlug,
  type AssetTarget,
  type AudioKind,
  type CharacterAsset,
  type StoryBundle,
  type VariableDefinition,
  type CharacterFraming
} from "@branchcut/core";
import { StoryAudioEngine, characterTransform } from "@branchcut/player";
import {
  AlertTriangle,
  Edit3,
  Film,
  Image as ImageIcon,
  Layers,
  Music,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Square,
  Tag,
  Trash2,
  Upload,
  Users,
  X
} from "lucide-react";
import { LARGE_ASSET_BYTES } from "../assetBlobStore.js";

export type AssetLibraryTab =
  | "all"
  | "characters"
  | "backgrounds"
  | "cutscenes"
  | "audio"
  | "variables";

export interface AssetLibraryOpenRequest {
  tab: AssetLibraryTab;
  focusCharacterId?: string;
  onAssetCreated?: (assetId: string, subKey?: string) => void;
}

export interface AssetLibraryModalProps {
  bundle: StoryBundle;
  english?: boolean;
  initialTab: AssetLibraryTab;
  focusCharacterId?: string;
  resolveAssetUrl: (relPath: string) => string;
  assetSizeMap: Record<string, number>;
  hasLocalDir: boolean;
  onRegisterAssetFile: (relativePath: string, file: File) => Promise<void>;
  onUpdateBundle: (updater: (prev: StoryBundle) => StoryBundle) => void;
  onJumpToNode: (nodeId: string) => void;
  onNotify: (msg: string) => void;
  onAssetCreated?: (assetId: string, subKey?: string) => void;
  onClose: () => void;
  embedded?: boolean;
}

const COLOR_SWATCHES = [
  "#38bdf8",
  "#f59e0b",
  "#f43f5e",
  "#10b981",
  "#a78bfa",
  "#fb923c",
  "#e2e8f0"
];

function formatFileSize(bytes?: number): string | null {
  if (!bytes) return null;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function getFileExt(filename: string, fallback: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx === -1) return fallback;
  return filename.slice(idx + 1).toLowerCase().replace(/[^a-z0-9]/g, "") || fallback;
}

export const AssetLibraryModal: React.FC<AssetLibraryModalProps> = ({
  bundle,
  english: englishProp,
  initialTab,
  focusCharacterId,
  resolveAssetUrl,
  assetSizeMap,
  hasLocalDir,
  onRegisterAssetFile,
  onUpdateBundle,
  onJumpToNode,
  onNotify,
  onAssetCreated,
  onClose,
  embedded = false
}) => {
  const [tab, setTab] = useState<AssetLibraryTab>(initialTab);
  const english = englishProp ?? bundle.project.locale.toLowerCase().startsWith("en");
  const [search, setSearch] = useState("");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [bgTagFilter, setBgTagFilter] = useState("ALL");

  const charIds = Object.keys(bundle.project.assets.characters);
  const [selectedCharId, setSelectedCharId] = useState<string | null>(
    focusCharacterId && bundle.project.assets.characters[focusCharacterId]
      ? focusCharacterId
      : charIds[0] ?? null
  );

  // Safe delete confirmation state (supports assets + variables)
  const [pendingDelete, setPendingDelete] = useState<{
    target: AssetTarget | { kind: "variable"; id: string };
    title: string;
    usageNodes: Array<{ nodeId: string; nodeTitle: string }>;
  } | null>(null);

  // Rename inline prompt state (supports assets + variables)
  const [zoomed, setZoomed] = useState<{ src: string; label: string } | null>(null);
  const [renaming, setRenaming] = useState<{
    target: AssetTarget | { kind: "variable"; id: string };
    draftId: string;
  } | null>(null);

  // Audio preview engine
  const audioPreviewRef = useRef<StoryAudioEngine | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  useEffect(() => {
    const engine = new StoryAudioEngine(resolveAssetUrl);
    audioPreviewRef.current = engine;
    return () => {
      engine.dispose();
      audioPreviewRef.current = null;
    };
  }, [resolveAssetUrl]);

  const unusedReport = useMemo(() => findUnusedAssets(bundle), [bundle]);
  const unusedVars = useMemo(() => findUnusedVariables(bundle), [bundle]);

  const bgAllTags = useMemo(() => {
    const set = new Set<string>();
    for (const entry of Object.values(bundle.project.assets.backgrounds)) {
      for (const t of getImageAssetTags(entry)) set.add(t);
    }
    return [...set];
  }, [bundle.project.assets.backgrounds]);

  const requestSafeDelete = (target: AssetTarget, title: string) => {
    const usages = findAssetUsages(bundle, target);
    const usageNodes = getDistinctUsageNodes(usages);

    // Prevent deleting the only expression of a character
    if (target.kind === "expression") {
      const char = bundle.project.assets.characters[target.characterId];
      if (char && Object.keys(char.expressions).length <= 1) {
        onNotify("최소 1개의 기본(default) 표정은 유지되어야 합니다.");
        return;
      }
      const defKey = char ? getCharacterDefaultExpressionKey(char) : "default";
      if (target.expressionId === defKey || target.expressionId === "default") {
        onNotify("필수 'default' 표정은 삭제할 수 없습니다. 새 이미지를 덮어씌워 교체하세요.");
        return;
      }
    }

    if (usageNodes.length === 0) {
      onUpdateBundle((prev) => removeAssetSafe(prev, target));
      if (target.kind === "character" && selectedCharId === target.id) {
        const nextIds = Object.keys(bundle.project.assets.characters).filter(
          (id) => id !== target.id
        );
        setSelectedCharId(nextIds[0] ?? null);
      }
      onNotify(`'${title}' 에셋을 삭제했습니다.`);
      return;
    }

    setPendingDelete({ target, title, usageNodes });
  };

  const confirmSafeDelete = () => {
    if (!pendingDelete) return;
    const { target, title } = pendingDelete;
    if (target.kind === "variable") {
      onUpdateBundle((prev) => removeVariableSafe(prev, target.id));
      onNotify(`파라미터 '${title}'의 연산/조건 참조를 정리하고 안전하게 삭제했습니다.`);
      setPendingDelete(null);
      return;
    }
    onUpdateBundle((prev) => removeAssetSafe(prev, target));
    if (target.kind === "character" && selectedCharId === target.id) {
      const nextIds = Object.keys(bundle.project.assets.characters).filter(
        (id) => id !== target.id
      );
      setSelectedCharId(nextIds[0] ?? null);
    }
    onNotify(
      target.kind === "expression"
        ? `'${title}' 표정을 삭제하고 사용처를 default 표정으로 일괄 치환했습니다.`
        : `'${title}' 에셋의 참조를 해제하고 안전하게 삭제했습니다.`
    );
    setPendingDelete(null);
  };

  const commitRename = () => {
    if (!renaming) return;
    if (renaming.target.kind === "variable") {
      const res = renameVariableId(bundle, renaming.target.id, renaming.draftId);
      if (res.error) {
        onNotify(res.error);
        return;
      }
      if (res.renamed) {
        onUpdateBundle(() => res.bundle);
        onNotify(
          `파라미터 ID를 '${sanitizeAssetSlug(renaming.draftId)}'로 일괄 치환했습니다.`
        );
      }
      setRenaming(null);
      return;
    }
    const res = renameAssetId(bundle, renaming.target, renaming.draftId);
    if (res.error) {
      onNotify(res.error);
      return;
    }
    if (res.renamed) {
      onUpdateBundle(() => res.bundle);
      if (renaming.target.kind === "character" && selectedCharId === renaming.target.id) {
        setSelectedCharId(sanitizeAssetSlug(renaming.draftId));
      }
      onNotify(`ID를 '${sanitizeAssetSlug(renaming.draftId)}'로 일괄 치환했습니다.`);
    }
    setRenaming(null);
  };

  const handleCreateVariable = () => {
    const label = window.prompt("새 정수형 히든 파라미터의 한글 이름을 입력하세요 (예: 행운, 경계도):");
    if (!label || !label.trim()) return;
    const idInput = window.prompt("영문 ID를 입력하세요 (예: luck, alert):", "");
    const rawId = idInput?.trim()
      ? sanitizeAssetSlug(idInput)
      : `var_${Date.now().toString(36).slice(-4)}`;
    if (bundle.project.variables[rawId]) {
      onNotify(`파라미터 ID '${rawId}'가 이미 존재합니다.`);
      return;
    }
    const def: VariableDefinition = {
      label: label.trim(),
      type: "int",
      defaultValue: 0,
      scope: "run"
    };
    onUpdateBundle((prev) => ({
      ...prev,
      project: {
        ...prev.project,
        variables: {
          ...prev.project.variables,
          [rawId]: def
        }
      }
    }));
    onAssetCreated?.(rawId);
    onNotify(`정수형 파라미터 '${label.trim()} (${rawId})'를 등록했습니다.`);
  };

  const requestDeleteVariable = (varId: string, label: string) => {
    const usages = findVariableUsages(bundle, varId);
    const distinct: Array<{ nodeId: string; nodeTitle: string }> = [];
    const seen = new Set<string>();
    for (const u of usages) {
      if (!seen.has(u.nodeId)) {
        seen.add(u.nodeId);
        distinct.push({ nodeId: u.nodeId, nodeTitle: u.nodeTitle });
      }
    }
    if (distinct.length === 0) {
      onUpdateBundle((prev) => removeVariableSafe(prev, varId));
      onNotify(`파라미터 '${label}'를 삭제했습니다.`);
      return;
    }
    setPendingDelete({
      target: { kind: "variable", id: varId },
      title: `${label} (${varId})`,
      usageNodes: distinct
    });
  };

  // ---------- Character Actions ----------
  const handleCreateCharacter = () => {
    const rawName = window.prompt("새 캐릭터의 표시 이름을 입력하세요 (예: 지훈):");
    if (!rawName || !rawName.trim()) return;
    const baseSlug = sanitizeAssetSlug(rawName);
    const id = bundle.project.assets.characters[baseSlug]
      ? `${baseSlug}_${Date.now().toString(36).slice(-3)}`
      : baseSlug;
    const color = COLOR_SWATCHES[charIds.length % COLOR_SWATCHES.length]!;
    const placeholderPath = `assets/char/${id}_default.png`;

    onUpdateBundle((prev) => ({
      ...prev,
      project: {
        ...prev.project,
        assets: {
          ...prev.project.assets,
          characters: {
            ...prev.project.assets.characters,
            [id]: {
              name: rawName.trim(),
              themeColor: color,
              scale: 1,
              offsetY: 0,
              defaultExpression: "default",
              expressions: {
                default: { path: placeholderPath, label: "기본" }
              }
            }
          }
        }
      }
    }));
    setSelectedCharId(id);
    onAssetCreated?.(id, "default");
    onNotify(`캐릭터 '${rawName.trim()}'를 등록했습니다. default 표정 이미지를 올려주세요.`);
  };

  const handleUploadExpression = async (
    charId: string,
    exprKey: string,
    label: string,
    file: File
  ) => {
    const ext = getFileExt(file.name, "png");
    const relPath = `assets/char/${charId}_${exprKey}.${ext}`;
    await onRegisterAssetFile(relPath, file);
    onUpdateBundle((prev) => {
      const char = prev.project.assets.characters[charId];
      if (!char) return prev;
      return {
        ...prev,
        project: {
          ...prev.project,
          assets: {
            ...prev.project.assets,
            characters: {
              ...prev.project.assets.characters,
              [charId]: {
                ...char,
                expressions: {
                  ...char.expressions,
                  [exprKey]: { path: relPath, label }
                }
              }
            }
          }
        }
      };
    });
    onAssetCreated?.(charId, exprKey);
    onNotify(`표정 '${label} (${exprKey})' 이미지를 등록했습니다.`);
  };

  const handleBatchDropExpressions = async (charId: string, fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp|svg|gif)$/i.test(f.name));
    if (files.length === 0) return;
    const updates: Record<string, { path: string; label: string }> = {};
    for (const file of files) {
      const matched = matchExpressionPresetFromFilename(file.name);
      const ext = getFileExt(file.name, "png");
      const relPath = `assets/char/${charId}_${matched.key}.${ext}`;
      await onRegisterAssetFile(relPath, file);
      updates[matched.key] = { path: relPath, label: matched.label };
    }
    onUpdateBundle((prev) => {
      const char = prev.project.assets.characters[charId];
      if (!char) return prev;
      return {
        ...prev,
        project: {
          ...prev.project,
          assets: {
            ...prev.project.assets,
            characters: {
              ...prev.project.assets.characters,
              [charId]: {
                ...char,
                expressions: {
                  ...char.expressions,
                  ...updates
                }
              }
            }
          }
        }
      };
    });
    onNotify(`${files.length}개 표정 이미지를 파일명 기준으로 자동 매핑했습니다.`);
  };

  const handleAddCustomExpression = (charId: string) => {
    const label = window.prompt("새 커스텀 표정의 한글 라벨을 입력하세요 (예: 결연함, 화남):");
    if (!label || !label.trim()) return;
    const keyInput = window.prompt(
      "영문 키(ID)를 입력하세요 (비우면 자동 생성, 예: angry):",
      ""
    );
    const char = bundle.project.assets.characters[charId];
    if (!char) return;
    const rawKey = keyInput?.trim()
      ? sanitizeAssetSlug(keyInput)
      : `expr_${Date.now().toString(36).slice(-4)}`;
    if (char.expressions[rawKey]) {
      onNotify(`표정 키 '${rawKey}'가 이미 존재합니다.`);
      return;
    }
    const relPath = `assets/char/${charId}_${rawKey}.png`;
    onUpdateBundle((prev) => {
      const cur = prev.project.assets.characters[charId];
      if (!cur) return prev;
      return {
        ...prev,
        project: {
          ...prev.project,
          assets: {
            ...prev.project.assets,
            characters: {
              ...prev.project.assets.characters,
              [charId]: {
                ...cur,
                expressions: {
                  ...cur.expressions,
                  [rawKey]: { path: relPath, label: label.trim() }
                }
              }
            }
          }
        }
      };
    });
    onAssetCreated?.(charId, rawKey);
    onNotify(`커스텀 표정 '${label.trim()}'을 추가했습니다. 이미지를 업로드하세요.`);
  };

  // ---------- Background / CG / Audio Upload Actions ----------
  const handleUploadImages = async (
    kind: "backgrounds" | "cutscenes",
    fileList: FileList | File[]
  ) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const folder = kind === "backgrounds" ? "bg" : "cg";
    const prefix = kind === "backgrounds" ? "bg_" : "cg_";
    let lastId = "";

    const newEntries: Record<string, { path: string; label: string; tags?: string[] }> = {};
    for (const file of files) {
      const base = file.name.replace(/\.[^.]+$/, "");
      const slug = sanitizeAssetSlug(base);
      const rawId = slug.startsWith(prefix) ? slug : `${prefix}${slug}`;
      const existing = bundle.project.assets[kind];
      const id =
        existing[rawId] || newEntries[rawId]
          ? `${rawId}_${Date.now().toString(36).slice(-3)}`
          : rawId;
      const ext = getFileExt(file.name, "png");
      const relPath = `assets/${folder}/${id}.${ext}`;
      await onRegisterAssetFile(relPath, file);
      newEntries[id] = {
        path: relPath,
        label: base,
        ...(kind === "backgrounds" ? { tags: [] } : {})
      };
      lastId = id;
    }

    onUpdateBundle((prev) => ({
      ...prev,
      project: {
        ...prev.project,
        assets: {
          ...prev.project.assets,
          [kind]: {
            ...prev.project.assets[kind],
            ...newEntries
          }
        }
      }
    }));
    if (lastId) onAssetCreated?.(lastId);
    onNotify(
      `${files.length}개의 ${kind === "backgrounds" ? "배경" : "컷신 CG"} 이미지를 등록했습니다.`
    );
  };

  const handleUploadAudio = async (fileList: FileList | File[], audioKind: AudioKind) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const prefix = audioKind === "bgm" ? "bgm_" : "sfx_";
    const newEntries: Record<string, { src: string[]; label: string; kind: AudioKind }> = {};
    let lastId = "";

    for (const file of files) {
      const base = file.name.replace(/\.[^.]+$/, "");
      const slug = sanitizeAssetSlug(base);
      const rawId = slug.startsWith(prefix) ? slug : `${prefix}${slug}`;
      const existing = bundle.project.assets.audio;
      const id =
        existing[rawId] || newEntries[rawId]
          ? `${rawId}_${Date.now().toString(36).slice(-3)}`
          : rawId;
      const ext = getFileExt(file.name, "ogg");
      const relPath = `assets/audio/${id}.${ext}`;
      await onRegisterAssetFile(relPath, file);
      newEntries[id] = { src: [relPath], label: base, kind: audioKind };
      lastId = id;
    }

    onUpdateBundle((prev) => ({
      ...prev,
      project: {
        ...prev.project,
        assets: {
          ...prev.project.assets,
          audio: {
            ...prev.project.assets.audio,
            ...newEntries
          }
        }
      }
    }));
    if (lastId) onAssetCreated?.(lastId);
    onNotify(`${files.length}개의 오디오 파일을 등록했습니다.`);
  };

  const toggleAudioPreview = (audioId: string) => {
    const engine = audioPreviewRef.current;
    if (!engine) return;
    engine.unlock();
    if (playingAudioId === audioId) {
      engine.stopBgm(0);
      setPlayingAudioId(null);
      return;
    }
    const entry = bundle.project.assets.audio[audioId];
    if (!entry) return;
    const kind = getAudioAssetKind(audioId, entry);
    engine.stopBgm(0);
    if (kind === "sfx") {
      engine.playSfx(entry);
      setPlayingAudioId(audioId);
      setTimeout(() => setPlayingAudioId((cur) => (cur === audioId ? null : cur)), 700);
    } else {
      engine.playBgm(entry, 100);
      setPlayingAudioId(audioId);
    }
  };

  const selectedChar: CharacterAsset | null =
    selectedCharId ? bundle.project.assets.characters[selectedCharId] ?? null : null;

  const q = search.trim().toLowerCase();

  const filteredCharIds = charIds.filter((id) => {
    if (unusedOnly && !unusedReport.characters.has(id)) return false;
    if (!q) return true;
    const c = bundle.project.assets.characters[id]!;
    return id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q) || (c.role ?? "").toLowerCase().includes(q);
  });

  const filteredBgIds = Object.keys(bundle.project.assets.backgrounds).filter((id) => {
    const entry = bundle.project.assets.backgrounds[id]!;
    if (unusedOnly && !unusedReport.backgrounds.has(id)) return false;
    if (bgTagFilter !== "ALL" && !getImageAssetTags(entry).includes(bgTagFilter)) {
      return false;
    }
    if (!q) return true;
    return (
      id.toLowerCase().includes(q) ||
      getImageAssetLabel(id, entry).toLowerCase().includes(q) ||
      (typeof entry === "string" ? "" : entry.description ?? "").toLowerCase().includes(q) ||
      getImageAssetTags(entry).some((t) => t.toLowerCase().includes(q))
    );
  });

  const filteredCgIds = Object.keys(bundle.project.assets.cutscenes).filter((id) => {
    const entry = bundle.project.assets.cutscenes[id]!;
    if (unusedOnly && !unusedReport.cutscenes.has(id)) return false;
    if (!q) return true;
    return (
      id.toLowerCase().includes(q) ||
      getImageAssetLabel(id, entry).toLowerCase().includes(q) ||
      (typeof entry === "string" ? "" : entry.description ?? "").toLowerCase().includes(q)
    );
  });

  const filteredAudioIds = Object.keys(bundle.project.assets.audio).filter((id) => {
    const entry = bundle.project.assets.audio[id]!;
    if (unusedOnly && !unusedReport.audio.has(id)) return false;
    if (!q) return true;
    return (
      id.toLowerCase().includes(q) ||
      getAudioAssetLabel(id, entry).toLowerCase().includes(q) ||
      (typeof entry === "string" ? "" : entry.description ?? "").toLowerCase().includes(q)
    );
  });

  const varIds = Object.keys(bundle.project.variables);
  const filteredVarIds = varIds.filter((id) => {
    const def = bundle.project.variables[id]!;
    if (unusedOnly && !unusedVars.has(id)) return false;
    if (!q) return true;
    return (
      id.toLowerCase().includes(q) ||
      def.label.toLowerCase().includes(q) ||
      (def.description ?? "").toLowerCase().includes(q)
    );
  });

  const renderUsagePill = (target: AssetTarget) => {
    const usages = findAssetUsages(bundle, target);
    const distinctNodes = getDistinctUsageNodes(usages);
    if (distinctNodes.length === 0) {
      return <span className="ed-usage-pill ed-usage-unused">{english ? "Unused" : "미사용"}</span>;
    }
    return (
      <button
        type="button"
        className="ed-usage-pill ed-usage-active"
        title={distinctNodes.map((n) => `${n.nodeTitle} (${n.nodeId})`).join("\n")}
        onClick={() => {
          onJumpToNode(distinctNodes[0]!.nodeId);
          onClose();
        }}
      >
        {english ? `Used in ${distinctNodes.length} node(s)` : `${distinctNodes.length}개 노드 사용 중`}
      </button>
    );
  };

  const renderSizeWarning = (relPath: string | null) => {
    if (!relPath) return null;
    const size = assetSizeMap[relPath];
    if (!size) return null;
    if (size > LARGE_ASSET_BYTES) {
      return (
        <span className="ed-size-warn" title="2MB 초과: WebP/PNG 경량화를 권장합니다">
          <AlertTriangle size={11} /> {formatFileSize(size)}
        </span>
      );
    }
    return <span className="ed-size-ok">{formatFileSize(size)}</span>;
  };

  const updateChar = (charId: string, updater: (c: CharacterAsset) => CharacterAsset) => {
    onUpdateBundle((prev) => {
      const cur = prev.project.assets.characters[charId];
      if (!cur) return prev;
      return {
        ...prev,
        project: {
          ...prev.project,
          assets: {
            ...prev.project.assets,
            characters: {
              ...prev.project.assets.characters,
              [charId]: updater(cur)
            }
          }
        }
      };
    });
  };

  const updateAssetMemo = (kind: "background" | "cutscene" | "audio", id: string, description: string) => {
    onUpdateBundle((prev) => {
      const assets = prev.project.assets;
      if (kind === "background") {
        const entry = assets.backgrounds[id]; if (!entry) return prev;
        return { ...prev, project: { ...prev.project, assets: { ...assets, backgrounds: { ...assets.backgrounds, [id]: typeof entry === "string" ? { path: entry, description } : { ...entry, description } } } } };
      }
      if (kind === "cutscene") {
        const entry = assets.cutscenes[id]; if (!entry) return prev;
        return { ...prev, project: { ...prev.project, assets: { ...assets, cutscenes: { ...assets.cutscenes, [id]: typeof entry === "string" ? { path: entry, description } : { ...entry, description } } } } };
      }
      const entry = assets.audio[id]; if (!entry) return prev;
      return { ...prev, project: { ...prev.project, assets: { ...assets, audio: { ...assets.audio, [id]: typeof entry === "string" ? { src: [entry], description } : { ...entry, description } } } } };
    });
  };

  const allAssets = [
    ...filteredBgIds.map((id) => { const entry = bundle.project.assets.backgrounds[id]!; return { kind: "background" as const, id, label: getImageAssetLabel(id, entry), path: getImageAssetPath(entry), description: typeof entry === "string" ? "" : entry.description ?? "" }; }),
    ...(bgTagFilter === "ALL" ? filteredCgIds : []).map((id) => { const entry = bundle.project.assets.cutscenes[id]!; return { kind: "cutscene" as const, id, label: getImageAssetLabel(id, entry), path: getImageAssetPath(entry), description: typeof entry === "string" ? "" : entry.description ?? "" }; }),
    ...(bgTagFilter === "ALL" ? filteredAudioIds : []).map((id) => { const entry = bundle.project.assets.audio[id]!; return { kind: "audio" as const, id, label: getAudioAssetLabel(id, entry), path: getAudioAssetSources(entry)[0], description: typeof entry === "string" ? "" : entry.description ?? "" }; })
  ];

  return (
    <div className={`ed-modal-backdrop ${embedded ? "ed-lib-embedded" : ""}`} role="dialog" aria-label={english ? "Asset Library" : "통합 에셋 라이브러리"}>
      <div className="ed-lib-modal">
        {/* Header */}
        {!embedded && <header className="ed-lib-header">
          <div className="ed-lib-title-group">
            <h2>{english ? "Asset and Character Library" : "에셋·캐릭터 라이브러리"}</h2>
            <span className="ed-lib-storage-badge">
              {hasLocalDir
                ? (english ? "Local folder (assets/ copied automatically)" : "로컬 폴더 모드 (assets/ 자동 복사)")
                : (english ? "Browser storage (IndexedDB Blob cache)" : "브라우저 모드 (IndexedDB Blob 캐시)")}
            </span>
          </div>
          {!embedded && <button type="button" className="ed-icon-mini" onClick={onClose} aria-label={english ? "Close" : "닫기"}>
            <X size={16} />
          </button>}
        </header>}

        {/* Tab & Filter Bar */}
        <div className={embedded ? "ed-header-row ed-view-toolbar ed-lib-bar" : "ed-lib-bar"}>
          <div className="ed-lib-tabs">
            {(!embedded || initialTab !== "characters") && <button type="button" className={`ed-lib-tab ${tab === "all" ? "ed-lib-tab-active" : ""}`} onClick={() => setTab("all")}>{english ? "All" : "전체"} ({Object.keys(bundle.project.assets.backgrounds).length + Object.keys(bundle.project.assets.cutscenes).length + Object.keys(bundle.project.assets.audio).length})</button>}
            {(!embedded || initialTab === "characters") && <button
              type="button"
              className={`ed-lib-tab ${tab === "characters" ? "ed-lib-tab-active" : ""}`}
              onClick={() => setTab("characters")}
            >
              <Users size={14} /> {english ? "Characters" : "캐릭터"} ({charIds.length})
            </button>}
            {(!embedded || initialTab !== "characters") && <><button
              type="button"
              className={`ed-lib-tab ${tab === "backgrounds" ? "ed-lib-tab-active" : ""}`}
              onClick={() => setTab("backgrounds")}
            >
              <ImageIcon size={14} /> {english ? "Backgrounds" : "배경"} ({Object.keys(bundle.project.assets.backgrounds).length})
            </button>
            <button
              type="button"
              className={`ed-lib-tab ${tab === "cutscenes" ? "ed-lib-tab-active" : ""}`}
              onClick={() => setTab("cutscenes")}
            >
              <Film size={14} /> {english ? "Cutscene CG" : "컷신 CG"} ({Object.keys(bundle.project.assets.cutscenes).length})
            </button>
            <button
              type="button"
              className={`ed-lib-tab ${tab === "audio" ? "ed-lib-tab-active" : ""}`}
              onClick={() => setTab("audio")}
            >
              <Music size={14} /> {english ? "Audio" : "오디오"} ({Object.keys(bundle.project.assets.audio).length})
            </button>
            {!embedded && <button
              type="button"
              className={`ed-lib-tab ${tab === "variables" ? "ed-lib-tab-active" : ""}`}
              onClick={() => setTab("variables")}
            >
              <SlidersHorizontal size={14} /> {english ? "Variables" : "파라미터"} ({varIds.length})
            </button>}</>}
          </div>

          <div className="ed-lib-filters">
            <div className="ed-lib-search">
              <Search size={13} />
              <input
                type="text"
                value={search}
                placeholder={english ? "Search ID, label, tags, memo..." : "ID, 라벨, 태그, 메모 검색..."}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <label className="ed-check">
              <input
                type="checkbox"
                checked={unusedOnly}
                onChange={(e) => setUnusedOnly(e.target.checked)}
              />
              <span>{english ? "Unused only" : "미사용만 보기"}</span>
            </label>
          </div>
        </div>

        {/* Body */}
        <div className="ed-lib-body">
          {tab === "all" && <div className="ed-asset-grid-page"><div className="ed-asset-page-bar"><div className="ed-vpicker-tags"><button className={`ed-tag-pill ${bgTagFilter === "ALL" ? "ed-tag-active" : ""}`} onClick={() => setBgTagFilter("ALL")}>{english ? "All tags" : "모든 태그"}</button>{bgAllTags.map((tag) => <button key={tag} className={`ed-tag-pill ${bgTagFilter === tag ? "ed-tag-active" : ""}`} onClick={() => setBgTagFilter(tag)}>{tag}</button>)}</div><button className="ed-btn" onClick={() => setTab("backgrounds")}>{english ? "+ Register Asset" : "+ 새 에셋 등록"}</button></div><div className="ed-asset-cards-grid">{allAssets.map((asset) => <div key={`${asset.kind}:${asset.id}`} className="ed-asset-card"><div className="ed-asset-card-media">{asset.kind === "audio" ? <button className="ed-btn" onClick={() => toggleAudioPreview(asset.id)}>{playingAudioId === asset.id ? (english ? "Stop" : "정지") : (english ? "▶ Preview" : "▶ 미리듣기")}</button> : <img src={resolveAssetUrl(asset.path ?? "")} alt={asset.label} title="클릭하여 크게 보기" className="ed-zoomable" onClick={() => setZoomed({ src: resolveAssetUrl(asset.path ?? ""), label: asset.label })} />}</div><div className="ed-asset-card-body"><strong>{asset.kind === "background" ? (english ? "Background" : "배경") : asset.kind === "cutscene" ? (english ? "Cutscene CG" : "컷신 CG") : (english ? "Audio" : "오디오")} · {asset.label}</strong><code className="ed-asset-card-id">{asset.id}</code><textarea placeholder={english ? "Usage / direction memo" : "용도 / 연출 메모"} value={asset.description} onChange={(e) => updateAssetMemo(asset.kind, asset.id, e.target.value)} />{renderUsagePill({ kind: asset.kind, id: asset.id })}<button className="ed-btn ed-btn-xs" onClick={() => setTab(asset.kind === "background" ? "backgrounds" : asset.kind === "cutscene" ? "cutscenes" : "audio")}>{english ? "Edit details" : "상세 편집"}</button></div></div>)}</div></div>}
          {/* TAB 1: CHARACTERS */}
          {tab === "characters" && (
            <div className="ed-char-split">
              <div className="ed-char-sidebar">
                <button
                  type="button"
                  className="ed-btn ed-btn-primary ed-btn-full"
                  onClick={handleCreateCharacter}
                >
                  <Plus size={14} /> 새 캐릭터 등록
                </button>
                <div className="ed-char-sidebar-list">
                  {filteredCharIds.map((id) => {
                    const c = bundle.project.assets.characters[id]!;
                    const defKey = getCharacterDefaultExpressionKey(c);
                    const defPath = defKey ? getImageAssetPath(c.expressions[defKey]) : null;
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`ed-char-list-item ${
                          selectedCharId === id ? "ed-char-list-active" : ""
                        }`}
                        onClick={() => setSelectedCharId(id)}
                      >
                        <div className="ed-char-avatar">
                          {defPath ? (
                            <img src={resolveAssetUrl(defPath)} alt={c.name} />
                          ) : (
                            <Users size={16} />
                          )}
                        </div>
                        <div className="ed-char-list-meta">
                          <div className="ed-char-list-name">
                            <span
                              className="ed-vpicker-dot"
                              style={{ backgroundColor: c.themeColor ?? "#f59e0b" }}
                            />
                            {c.name}
                          </div>
                          <div className="ed-char-list-sub">
                            {id} · 표정 {Object.keys(c.expressions).length}종
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="ed-char-detail">
                {!selectedCharId || !selectedChar ? (
                  <div className="ed-lib-empty">
                    왼쪽에서 캐릭터를 선택하거나 `+ 새 캐릭터 등록`을 눌러주세요.
                  </div>
                ) : (
                  <>
                    <div className="ed-char-detail-head">
                      <div className="ed-char-meta-grid">
                        <label className="ed-field-sm">
                          <span>표시 이름</span>
                          <input
                            type="text"
                            value={selectedChar.name}
                            onChange={(e) =>
                              updateChar(selectedCharId, (c) => ({
                                ...c,
                                name: e.target.value
                              }))
                            }
                          />
                        </label>
                        <label className="ed-field-sm"><span>역할</span><input value={selectedChar.role ?? ""} onChange={(e) => updateChar(selectedCharId, (c) => ({ ...c, role: e.target.value }))} /></label>
                        <label className="ed-field-sm"><span>캐릭터 설명 / 설정 메모</span><textarea value={selectedChar.description ?? ""} onChange={(e) => updateChar(selectedCharId, (c) => ({ ...c, description: e.target.value }))} /></label>
                        <div className="ed-field-sm">
                          <span>내부 영문 ID</span>
                          <div className="ed-inline-id-row">
                            <code className="ed-insp-id">{selectedCharId}</code>
                            <button
                              type="button"
                              className="ed-btn ed-btn-xs"
                              onClick={() =>
                                setRenaming({
                                  target: { kind: "character", id: selectedCharId },
                                  draftId: selectedCharId
                                })
                              }
                            >
                              <Edit3 size={11} /> ID 변경
                            </button>
                            {renderUsagePill({ kind: "character", id: selectedCharId })}
                          </div>
                        </div>

                        <div className="ed-field-sm">
                          <span>대화창 이름표 색상 (themeColor)</span>
                          <div className="ed-color-row">
                            <input
                              type="color"
                              value={selectedChar.themeColor ?? "#f59e0b"}
                              onChange={(e) =>
                                updateChar(selectedCharId, (c) => ({
                                  ...c,
                                  themeColor: e.target.value
                                }))
                              }
                            />
                            {COLOR_SWATCHES.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                className="ed-color-swatch"
                                style={{ backgroundColor: hex }}
                                onClick={() =>
                                  updateChar(selectedCharId, (c) => ({
                                    ...c,
                                    themeColor: hex
                                  }))
                                }
                              />
                            ))}
                          </div>
                        </div>

                        <label className="ed-field-sm">
                          <span>무대 구도 (16:9)</span>
                          <select
                            value={selectedChar.framing ?? "bust"}
                            onChange={(e) =>
                              updateChar(selectedCharId, (c) => ({
                                ...c,
                                framing: e.target.value as CharacterFraming
                              }))
                            }
                          >
                            <option value="bust">상반신 (기본)</option>
                            <option value="full">전신 (작은 유닛)</option>
                          </select>
                        </label>

                        <div className="ed-grid-2">
                          <label className="ed-field-sm">
                            <span>기본 크기 ({(selectedChar.scale ?? 1).toFixed(2)}x)</span>
                            <input
                              type="range"
                              min={0.5}
                              max={1.8}
                              step={0.05}
                              value={selectedChar.scale ?? 1}
                              onChange={(e) =>
                                updateChar(selectedCharId, (c) => ({
                                  ...c,
                                  scale: Number(e.target.value)
                                }))
                              }
                            />
                          </label>
                          <label className="ed-field-sm">
                            <span>높이 보정 ({selectedChar.offsetY ?? 0}px)</span>
                            <input
                              type="range"
                              min={-120}
                              max={120}
                              step={4}
                              value={selectedChar.offsetY ?? 0}
                              onChange={(e) =>
                                updateChar(selectedCharId, (c) => ({
                                  ...c,
                                  offsetY: Number(e.target.value)
                                }))
                              }
                            />
                          </label>
                        </div>
                      </div>

                      {/* Live miniature stage preview for scale / offsetY / themeColor */}
                      <div className="ed-char-stage-preview">
                        <div className="ed-mini-stage">
                          {(() => {
                            const defKey = getCharacterDefaultExpressionKey(selectedChar);
                            const defPath = defKey
                              ? getImageAssetPath(selectedChar.expressions[defKey])
                              : null;
                            return defPath ? (
                              // same slot geometry and transform as the player's center slot
                              <div className="bc-char-slot bc-char-center">
                                <img
                                  src={resolveAssetUrl(defPath)}
                                  alt={selectedChar.name}
                                  className="bc-char-img"
                                  style={{
                                    transform: characterTransform(selectedChar),
                                    transformOrigin: "bottom center"
                                  }}
                                />
                              </div>
                            ) : (
                              <span className="ed-mini-stage-empty">NO IMAGE</span>
                            );
                          })()}
                          <span
                            className="ed-mini-stage-badge"
                            style={{ backgroundColor: selectedChar.themeColor ?? "#f59e0b" }}
                          >
                            {selectedChar.name}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="ed-btn ed-btn-xs ed-btn-err ed-btn-full"
                          onClick={() =>
                            requestSafeDelete(
                              { kind: "character", id: selectedCharId },
                              selectedChar.name
                            )
                          }
                        >
                          <Trash2 size={12} /> 캐릭터 삭제
                        </button>
                      </div>
                    </div>

                    {/* Batch Drag & Drop Zone */}
                    <div
                      className="ed-batch-dropzone"
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        void handleBatchDropExpressions(selectedCharId, e.dataTransfer.files);
                      }}
                    >
                      <Upload size={16} />
                      <div>
                        <strong>표정 일괄 드래그 매핑 (Batch Import)</strong>
                        <p>
                          <code>{selectedCharId}_default.png</code>,{" "}
                          <code>{selectedCharId}_panic.png</code>,{" "}
                          <code>{selectedCharId}_놀람.png</code> 등을 한꺼번에 끌어다 놓으면
                          프리셋 슬롯에 자동 배치됩니다.
                        </p>
                      </div>
                      <label className="ed-btn ed-btn-xs">
                        파일 여러 개 선택
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          style={{ display: "none" }}
                          onChange={(e) => {
                            if (e.target.files) {
                              void handleBatchDropExpressions(selectedCharId, e.target.files);
                            }
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>

                    {/* Expression Slots Grid: default + 5 Presets + Custom */}
                    <div className="ed-expr-section-head">
                      <h3>표정 슬롯 (default 필수 + 프리셋 5종 + 커스텀)</h3>
                      <button
                        type="button"
                        className="ed-btn ed-btn-xs"
                        onClick={() => handleAddCustomExpression(selectedCharId)}
                      >
                        <Plus size={12} /> 커스텀 표정 추가
                      </button>
                    </div>

                    <div className="ed-expr-grid">
                      {(() => {
                        const presetKeys = new Set(EXPRESSION_PRESETS.map((p) => p.key));
                        const customKeys = Object.keys(selectedChar.expressions).filter(
                          (k) => !presetKeys.has(k)
                        );
                        const allSlots = [
                          ...EXPRESSION_PRESETS.map((p) => ({
                            key: p.key,
                            defaultLabel: p.label,
                            required: Boolean(p.required),
                            isPreset: true
                          })),
                          ...customKeys.map((k) => ({
                            key: k,
                            defaultLabel: getImageAssetLabel(k, selectedChar.expressions[k]),
                            required: false,
                            isPreset: false
                          }))
                        ];

                        return allSlots.map((slot) => {
                          const entry = selectedChar.expressions[slot.key];
                          const path = getImageAssetPath(entry);
                          const label = entry
                            ? getImageAssetLabel(slot.key, entry)
                            : slot.defaultLabel;
                          return (
                            <div
                              key={slot.key}
                              className={`ed-expr-card ${
                                entry ? "ed-expr-filled" : "ed-expr-empty"
                              }`}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) => {
                                e.preventDefault();
                                const f = e.dataTransfer.files?.[0];
                                if (f) {
                                  void handleUploadExpression(selectedCharId, slot.key, label, f);
                                }
                              }}
                            >
                              <div className="ed-expr-card-top">
                                <span className="ed-chip">
                                  {slot.key}
                                  {slot.required ? " · 필수" : ""}
                                </span>
                                {entry && renderSizeWarning(path)}
                                {entry && (
                                  <label
                                    htmlFor={`ed-expr-file-${slot.key}`}
                                    className="ed-icon-mini"
                                    title="이미지 교체"
                                  >
                                    <Upload size={11} />
                                  </label>
                                )}
                                {entry && !slot.required && (
                                  <button
                                    type="button"
                                    className="ed-icon-mini ed-icon-danger"
                                    title="표정 삭제"
                                    onClick={() =>
                                      requestSafeDelete(
                                        {
                                          kind: "expression",
                                          characterId: selectedCharId,
                                          expressionId: slot.key
                                        },
                                        `${selectedChar.name} / ${label}`
                                      )
                                    }
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                )}
                              </div>

                              <label className="ed-expr-thumb-box">
                                {path ? (
                                  <img
                                    src={resolveAssetUrl(path)}
                                    alt={label}
                                    title="클릭하여 크게 보기"
                                    className="ed-expr-thumb ed-zoomable"
                                    onClick={(e) => {
                                      // Stop the wrapping <label> from opening the file picker.
                                      e.preventDefault();
                                      setZoomed({ src: resolveAssetUrl(path), label });
                                    }}
                                  />
                                ) : (
                                  <div className="ed-expr-drop-hint">
                                    <Upload size={15} />
                                    <span>이미지 드롭/선택</span>
                                  </div>
                                )}
                                <input
                                  id={`ed-expr-file-${slot.key}`}
                                  type="file"
                                  accept="image/*"
                                  style={{ display: "none" }}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      void handleUploadExpression(selectedCharId, slot.key, label, f);
                                    }
                                    e.target.value = "";
                                  }}
                                />
                              </label>

                              {entry ? (
                                <input
                                  type="text"
                                  className="ed-expr-label-input"
                                  value={label}
                                  placeholder="한글 표시명"
                                  onChange={(e) =>
                                    updateChar(selectedCharId, (c) => ({
                                      ...c,
                                      expressions: {
                                        ...c.expressions,
                                        [slot.key]: {
                                          path: path!,
                                          label: e.target.value
                                        }
                                      }
                                    }))
                                  }
                                />
                              ) : (
                                <div className="ed-expr-empty-label">{slot.defaultLabel} (미등록)</div>
                              )}

                              {entry && (
                                <div className="ed-expr-card-foot">
                                  {renderUsagePill({
                                    kind: "expression",
                                    characterId: selectedCharId,
                                    expressionId: slot.key
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: BACKGROUNDS */}
          {tab === "backgrounds" && (
            <div className="ed-asset-grid-page">
              <div className="ed-asset-page-bar">
                <div className="ed-vpicker-tags">
                  <button
                    type="button"
                    className={`ed-tag-pill ${bgTagFilter === "ALL" ? "ed-tag-active" : ""}`}
                    onClick={() => setBgTagFilter("ALL")}
                  >
                    전체
                  </button>
                  {bgAllTags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`ed-tag-pill ${bgTagFilter === t ? "ed-tag-active" : ""}`}
                      onClick={() => setBgTagFilter(t)}
                    >
                      <Tag size={10} /> {t}
                    </button>
                  ))}
                </div>
                <label className="ed-btn ed-btn-primary">
                  <Upload size={14} /> 배경 이미지 추가 (다중 가능)
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: "none" }}
                    onChange={(e) => {
                      if (e.target.files) void handleUploadImages("backgrounds", e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              <div
                className="ed-asset-cards-grid"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleUploadImages("backgrounds", e.dataTransfer.files);
                }}
              >
                {filteredBgIds.map((id) => {
                  const entry = bundle.project.assets.backgrounds[id]!;
                  const path = getImageAssetPath(entry)!;
                  const label = getImageAssetLabel(id, entry);
                  const tags = getImageAssetTags(entry);
                  return (
                    <div key={id} className="ed-asset-card">
                      <div className="ed-asset-card-media">
                        <img
                          src={resolveAssetUrl(path)}
                          alt={label}
                          title="클릭하여 크게 보기"
                          className="ed-zoomable"
                          onClick={() => setZoomed({ src: resolveAssetUrl(path), label })}
                        />
                        <div className="ed-asset-card-overlay">
                          {renderSizeWarning(path)}
                        </div>
                      </div>
                      <div className="ed-asset-card-body">
                        <div className="ed-subcard-row">
                          <code className="ed-asset-card-id">{id}</code>
                          <div className="ed-beat-controls">
                            <button
                              type="button"
                              className="ed-icon-mini"
                              title="ID 변경 (전체 참조 자동 치환)"
                              onClick={() =>
                                setRenaming({
                                  target: { kind: "background", id },
                                  draftId: id
                                })
                              }
                            >
                              <Edit3 size={11} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-mini ed-icon-danger"
                              title="배경 삭제"
                              onClick={() =>
                                requestSafeDelete({ kind: "background", id }, label)
                              }
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={label}
                          placeholder="한글 배경 이름"
                          onChange={(e) =>
                            onUpdateBundle((prev) => ({
                              ...prev,
                              project: {
                                ...prev.project,
                                assets: {
                                  ...prev.project.assets,
                                  backgrounds: {
                                    ...prev.project.assets.backgrounds,
                                    [id]: { path, label: e.target.value, tags, description: typeof entry === "string" ? undefined : entry.description }
                                  }
                                }
                              }
                            }))
                          }
                        />
                        <input
                          type="text"
                          value={tags.join(", ")}
                          placeholder="태그 (쉼표 구분: 3층, 복도)"
                          onChange={(e) => {
                            const nextTags = e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            onUpdateBundle((prev) => ({
                              ...prev,
                              project: {
                                ...prev.project,
                                assets: {
                                  ...prev.project.assets,
                                  backgrounds: {
                                    ...prev.project.assets.backgrounds,
                                    [id]: { path, label, tags: nextTags, description: typeof entry === "string" ? undefined : entry.description }
                                  }
                                }
                              }
                            }));
                          }}
                        />
                        <div className="ed-subcard-row">
                          <span className="ed-asset-path">{path}</span>
                          {renderUsagePill({ kind: "background", id })}
                        </div>
                        <textarea placeholder="용도 / 연출 메모" value={typeof entry === "string" ? "" : entry.description ?? ""} onChange={(e) => onUpdateBundle((prev) => ({ ...prev, project: { ...prev.project, assets: { ...prev.project.assets, backgrounds: { ...prev.project.assets.backgrounds, [id]: { path, label, tags, description: e.target.value } } } } }))} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: CUTSCENE CGs */}
          {tab === "cutscenes" && (
            <div className="ed-asset-grid-page">
              <div className="ed-asset-page-bar">
                <span className="ed-help-text">
                  풀스크린 CG 및 만화 패널(`panel_sequence`)에서 사용할 일러스트를 등록하세요.
                </span>
                <label className="ed-btn ed-btn-primary">
                  <Upload size={14} /> 컷신 CG 추가 (다중 가능)
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: "none" }}
                    onChange={(e) => {
                      if (e.target.files) void handleUploadImages("cutscenes", e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>

              <div
                className="ed-asset-cards-grid"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleUploadImages("cutscenes", e.dataTransfer.files);
                }}
              >
                {filteredCgIds.map((id) => {
                  const entry = bundle.project.assets.cutscenes[id]!;
                  const path = getImageAssetPath(entry)!;
                  const label = getImageAssetLabel(id, entry);
                  return (
                    <div key={id} className="ed-asset-card">
                      <div className="ed-asset-card-media">
                        <img
                          src={resolveAssetUrl(path)}
                          alt={label}
                          title="클릭하여 크게 보기"
                          className="ed-zoomable"
                          onClick={() => setZoomed({ src: resolveAssetUrl(path), label })}
                        />
                        <div className="ed-asset-card-overlay">
                          {renderSizeWarning(path)}
                        </div>
                      </div>
                      <div className="ed-asset-card-body">
                        <div className="ed-subcard-row">
                          <code className="ed-asset-card-id">{id}</code>
                          <div className="ed-beat-controls">
                            <button
                              type="button"
                              className="ed-icon-mini"
                              title="ID 변경"
                              onClick={() =>
                                setRenaming({
                                  target: { kind: "cutscene", id },
                                  draftId: id
                                })
                              }
                            >
                              <Edit3 size={11} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-mini ed-icon-danger"
                              title="컷신 삭제"
                              onClick={() =>
                                requestSafeDelete({ kind: "cutscene", id }, label)
                              }
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={label}
                          placeholder="한글 CG 라벨"
                          onChange={(e) =>
                            onUpdateBundle((prev) => ({
                              ...prev,
                              project: {
                                ...prev.project,
                                assets: {
                                  ...prev.project.assets,
                                  cutscenes: {
                                    ...prev.project.assets.cutscenes,
                                    [id]: { path, label: e.target.value, description: typeof entry === "string" ? undefined : entry.description }
                                  }
                                }
                              }
                            }))
                          }
                        />
                        <div className="ed-subcard-row">
                          <span className="ed-asset-path">{path}</span>
                          {renderUsagePill({ kind: "cutscene", id })}
                        </div>
                        <textarea placeholder="용도 / 연출 메모" value={typeof entry === "string" ? "" : entry.description ?? ""} onChange={(e) => onUpdateBundle((prev) => ({ ...prev, project: { ...prev.project, assets: { ...prev.project.assets, cutscenes: { ...prev.project.assets.cutscenes, [id]: { path, label, description: e.target.value } } } } }))} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: AUDIO */}
          {tab === "audio" && (
            <div className="ed-asset-grid-page">
              <div className="ed-asset-page-bar">
                <span className="ed-help-text">
                  BGM / SFX 파일(.ogg, .mp3, .wav)을 등록하고 즉시 미리들을 수 있습니다.
                </span>
                <div className="ed-beat-controls">
                  <label className="ed-btn ed-btn-primary">
                    <Upload size={14} /> + BGM 추가
                    <input
                      type="file"
                      accept="audio/*"
                      multiple
                      style={{ display: "none" }}
                      onChange={(e) => {
                        if (e.target.files) void handleUploadAudio(e.target.files, "bgm");
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <label className="ed-btn">
                    <Upload size={14} /> + SFX 추가
                    <input
                      type="file"
                      accept="audio/*"
                      multiple
                      style={{ display: "none" }}
                      onChange={(e) => {
                        if (e.target.files) void handleUploadAudio(e.target.files, "sfx");
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="ed-audio-list">
                {filteredAudioIds.map((id) => {
                  const entry = bundle.project.assets.audio[id]!;
                  const sources = getAudioAssetSources(entry);
                  const label = getAudioAssetLabel(id, entry);
                  const kind = getAudioAssetKind(id, entry);
                  const isPlaying = playingAudioId === id;
                  return (
                    <div key={id} className="ed-audio-row">
                      <button
                        type="button"
                        className={`ed-btn ed-btn-xs ${isPlaying ? "ed-btn-play" : ""}`}
                        onClick={() => toggleAudioPreview(id)}
                        title={isPlaying ? "정지" : "미리듣기"}
                      >
                        {isPlaying ? <Square size={12} /> : <Play size={12} />}
                      </button>
                      <select
                        className="ed-audio-kind"
                        value={kind === "any" ? "bgm" : kind}
                        onChange={(e) =>
                          onUpdateBundle((prev) => ({
                            ...prev,
                            project: {
                              ...prev.project,
                              assets: {
                                ...prev.project.assets,
                                audio: {
                                  ...prev.project.assets.audio,
                                  [id]: {
                                    src: sources,
                                    label,
                                    kind: e.target.value as AudioKind,
                                    description: typeof entry === "string" ? undefined : entry.description
                                  }
                                }
                              }
                            }
                          }))
                        }
                      >
                        <option value="bgm">BGM</option>
                        <option value="sfx">SFX</option>
                      </select>
                      <code className="ed-asset-card-id">{id}</code>
                      <input
                        type="text"
                        className="ed-audio-label"
                        value={label}
                        onChange={(e) =>
                          onUpdateBundle((prev) => ({
                            ...prev,
                            project: {
                              ...prev.project,
                              assets: {
                                ...prev.project.assets,
                                audio: {
                                  ...prev.project.assets.audio,
                                  [id]: {
                                    src: sources,
                                    label: e.target.value,
                                    kind: kind === "any" ? undefined : kind,
                                    description: typeof entry === "string" ? undefined : entry.description
                                  }
                                }
                              }
                            }
                          }))
                        }
                      />
                      <span className="ed-asset-path">{sources[0]}</span>
                      <input placeholder="용도 / 연출 메모" value={typeof entry === "string" ? "" : entry.description ?? ""} onChange={(e) => onUpdateBundle((prev) => ({ ...prev, project: { ...prev.project, assets: { ...prev.project.assets, audio: { ...prev.project.assets.audio, [id]: { src: sources, label, kind: kind === "any" ? undefined : kind, description: e.target.value } } } } }))} />
                      {renderUsagePill({ kind: "audio", id })}
                      <button
                        type="button"
                        className="ed-icon-mini"
                        title="ID 변경"
                        onClick={() =>
                          setRenaming({ target: { kind: "audio", id }, draftId: id })
                        }
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        className="ed-icon-mini ed-icon-danger"
                        title="오디오 삭제"
                        onClick={() => requestSafeDelete({ kind: "audio", id }, label)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: INTEGER HIDDEN PARAMETERS (v0.2) */}
          {tab === "variables" && (
            <div className="ed-asset-grid-page">
              <div className="ed-asset-page-bar">
                <span className="ed-help-text">
                  모든 히든 파라미터는 <strong>정수형(int)</strong>으로 고정되며, 비율 곱셈(mul) 시 소수점은{" "}
                  <strong>무조건 버림(Math.trunc)</strong> 처리됩니다.
                </span>
                <button
                  type="button"
                  className="ed-btn ed-btn-primary"
                  onClick={handleCreateVariable}
                >
                  <Plus size={14} /> 새 파라미터 추가
                </button>
              </div>

              {filteredVarIds.length === 0 ? (
                <div className="ed-lib-empty">
                  등록된 히든 파라미터가 없습니다. `+ 새 파라미터 추가`를 눌러 시작하세요.
                </div>
              ) : (
                <div className="ed-var-grid">
                  {filteredVarIds.map((id) => {
                    const def = bundle.project.variables[id]!;
                    const usages = findVariableUsages(bundle, id);
                    const distinctNodes = new Map<string, string>();
                    for (const u of usages) distinctNodes.set(u.nodeId, u.nodeTitle);
                    const patchVar = (patch: Partial<VariableDefinition>) =>
                      onUpdateBundle((prev) => ({
                        ...prev,
                        project: {
                          ...prev.project,
                          variables: {
                            ...prev.project.variables,
                            [id]: { ...prev.project.variables[id]!, ...patch }
                          }
                        }
                      }));

                    return (
                      <div key={id} className="ed-var-card">
                        <div className="ed-subcard-row">
                          <div className="ed-inline-id-row">
                            <code className="ed-insp-id">{id}</code>
                            <span className="ed-chip">INT · RUN</span>
                          </div>
                          <div className="ed-beat-controls">
                            {distinctNodes.size === 0 ? (
                              <span className="ed-usage-pill ed-usage-unused">미사용</span>
                            ) : (
                              <button
                                type="button"
                                className="ed-usage-pill ed-usage-active"
                                onClick={() => {
                                  const firstId = [...distinctNodes.keys()][0]!;
                                  onJumpToNode(firstId);
                                  onClose();
                                }}
                              >
                                {distinctNodes.size}개 노드 사용 중
                              </button>
                            )}
                            <button
                              type="button"
                              className="ed-icon-mini"
                              title="ID 변경 (전체 연산/조건 자동 치환)"
                              onClick={() =>
                                setRenaming({
                                  target: { kind: "variable", id },
                                  draftId: id
                                })
                              }
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              className="ed-icon-mini ed-icon-danger"
                              title="파라미터 삭제"
                              onClick={() => requestDeleteVariable(id, def.label)}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        <div className="ed-grid-2">
                          <label className="ed-field-sm">
                            <span>한글 이름 (label)</span>
                            <input
                              type="text"
                              value={def.label}
                              onChange={(e) => patchVar({ label: e.target.value })}
                            />
                          </label>
                          <label className="ed-field-sm">
                            <span>초기값 (정수)</span>
                            <input
                              type="number"
                              step={1}
                              value={def.defaultValue}
                              onChange={(e) =>
                                patchVar({
                                  defaultValue: Math.trunc(Number(e.target.value) || 0)
                                })
                              }
                            />
                          </label>
                        </div>

                        <div className="ed-grid-2">
                          <label className="ed-field-sm">
                            <span>최솟값 min (선택)</span>
                            <input
                              type="number"
                              step={1}
                              placeholder="제한 없음"
                              value={def.min ?? ""}
                              onChange={(e) =>
                                patchVar({
                                  min:
                                    e.target.value === ""
                                      ? undefined
                                      : Math.trunc(Number(e.target.value))
                                })
                              }
                            />
                          </label>
                          <label className="ed-field-sm">
                            <span>최댓값 max (선택)</span>
                            <input
                              type="number"
                              step={1}
                              placeholder="제한 없음"
                              value={def.max ?? ""}
                              onChange={(e) =>
                                patchVar({
                                  max:
                                    e.target.value === ""
                                      ? undefined
                                      : Math.trunc(Number(e.target.value))
                                })
                              }
                            />
                          </label>
                        </div>

                        <label className="ed-field-sm">
                          <span>설명 (선택)</span>
                          <input
                            type="text"
                            placeholder="기획자용 메모"
                            value={def.description ?? ""}
                            onChange={(e) =>
                              patchVar({ description: e.target.value || undefined })
                            }
                          />
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Portal: a transformed ancestor would otherwise clip position: fixed to the panel. */}
        {zoomed && createPortal(
          <div
            className="ed-confirm-overlay ed-zoom-overlay"
            role="dialog"
            aria-label={zoomed.label}
            tabIndex={-1}
            ref={(el) => el?.focus()}
            onClick={() => setZoomed(null)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setZoomed(null);
              }
            }}
          >
            <img src={zoomed.src} alt={zoomed.label} />
            <div className="ed-zoom-caption">{zoomed.label}</div>
          </div>,
          document.body
        )}

        {/* Rename Sub-dialog */}
        {renaming && (
          <div className="ed-confirm-overlay">
            <div className="ed-confirm-card">
              <h3>에셋 ID 일괄 변경 (Rename Cascade)</h3>
              <p>
                새 영문 ID를 입력하면 프로젝트의 모든 씬과 분기점 스냅샷 참조가 자동으로
                치환됩니다 (Undo 지원).
              </p>
              <input
                type="text"
                value={renaming.draftId}
                autoFocus
                onChange={(e) =>
                  setRenaming({ ...renaming, draftId: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setRenaming(null);
                }}
              />
              <div className="ed-confirm-actions">
                <button
                  type="button"
                  className="ed-btn"
                  onClick={() => setRenaming(null)}
                >
                  취소
                </button>
                <button
                  type="button"
                  className="ed-btn ed-btn-primary"
                  onClick={commitRename}
                >
                  <Layers size={13} /> 일괄 치환 적용
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Safe Delete Sub-dialog */}
        {pendingDelete && (
          <div className="ed-confirm-overlay">
            <div className="ed-confirm-card">
              <h3>
                <AlertTriangle size={16} /> 사용 중인 에셋 삭제 확인
              </h3>
              <p>
                <strong>{pendingDelete.title}</strong> 에셋이 현재{" "}
                <strong>{pendingDelete.usageNodes.length}개 노드</strong>에서 사용 중입니다:
              </p>
              <ul className="ed-usage-list">
                {pendingDelete.usageNodes.map((n) => (
                  <li key={n.nodeId}>
                    {n.nodeTitle} (<code>{n.nodeId}</code>)
                  </li>
                ))}
              </ul>
              <div className="ed-confirm-actions">
                <button
                  type="button"
                  className="ed-btn"
                  onClick={() => setPendingDelete(null)}
                >
                  취소
                </button>
                <button
                  type="button"
                  className="ed-btn ed-btn-err"
                  onClick={confirmSafeDelete}
                >
                  {pendingDelete.target.kind === "expression"
                    ? "default 표정으로 일괄 치환 후 삭제"
                    : "참조 해제 후 안전 삭제"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
