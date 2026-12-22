import type {
  AudioAssetEntry,
  AudioKind,
  Beat,
  BranchNode,
  CharacterAsset,
  ImageAssetEntry,
  SceneFile,
  StoryBundle
} from "./types.js";

export interface ExpressionPreset {
  key: string;
  label: string;
  required?: boolean;
  aliases: string[];
}

export const EXPRESSION_PRESETS: readonly ExpressionPreset[] = [
  { key: "default", label: "기본", required: true, aliases: ["default", "neutral", "normal", "base", "기본"] },
  { key: "surprised", label: "놀람", aliases: ["surprised", "surprise", "shock", "놀람"] },
  { key: "panic", label: "당황", aliases: ["panic", "flustered", "scared", "afraid", "당황", "긴장"] },
  { key: "smile", label: "미소", aliases: ["smile", "happy", "gentle", "미소", "웃음"] },
  { key: "laugh", label: "크게웃기", aliases: ["laugh", "grin", "joy", "크게웃기", "폭소"] },
  { key: "cry", label: "울음", aliases: ["cry", "crying", "sad", "tears", "울음", "슬픔"] }
] as const;

export function getImageAssetPath(entry: ImageAssetEntry | undefined): string | null {
  if (!entry) return null;
  return typeof entry === "string" ? entry : entry.path;
}

export function getImageAssetLabel(
  id: string,
  entry: ImageAssetEntry | undefined
): string {
  if (!entry) return id;
  if (typeof entry === "string") {
    const preset = EXPRESSION_PRESETS.find((p) => p.key === id);
    return preset ? preset.label : id;
  }
  if (entry.label && entry.label.trim()) return entry.label;
  const preset = EXPRESSION_PRESETS.find((p) => p.key === id);
  return preset ? preset.label : id;
}

export function getImageAssetTags(entry: ImageAssetEntry | undefined): string[] {
  if (!entry || typeof entry === "string") return [];
  return entry.tags ?? [];
}

export function getAudioAssetSources(entry: AudioAssetEntry | undefined): string[] {
  if (!entry) return [];
  return typeof entry === "string" ? [entry] : entry.src;
}

export function getAudioAssetLabel(
  id: string,
  entry: AudioAssetEntry | undefined
): string {
  if (!entry || typeof entry === "string") return id;
  return entry.label && entry.label.trim() ? entry.label : id;
}

export function getAudioAssetKind(
  id: string,
  entry: AudioAssetEntry | undefined
): AudioKind | "any" {
  if (entry && typeof entry !== "string" && entry.kind) return entry.kind;
  if (id.startsWith("bgm")) return "bgm";
  if (id.startsWith("sfx")) return "sfx";
  return "any";
}

export function getCharacterDefaultExpressionKey(char: CharacterAsset): string | null {
  if (char.defaultExpression && char.expressions[char.defaultExpression]) {
    return char.defaultExpression;
  }
  if (char.expressions.default) return "default";
  if (char.expressions.neutral) return "neutral";
  const keys = Object.keys(char.expressions);
  return keys[0] ?? null;
}

/**
 * Runtime-safe character expression resolver:
 * 1. Exact expression key
 * 2. Character's defaultExpression / "default" / "neutral"
 * 3. First registered expression
 * 4. null (caller renders placeholder)
 */
export function resolveCharacterExpressionPath(
  char: CharacterAsset | undefined,
  expression: string
): string | null {
  if (!char) return null;
  const exact = getImageAssetPath(char.expressions[expression]);
  if (exact) return exact;
  const fallbackKey = getCharacterDefaultExpressionKey(char);
  return fallbackKey ? getImageAssetPath(char.expressions[fallbackKey]) : null;
}

export function sanitizeAssetSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || `asset_${Date.now().toString(36).slice(-4)}`;
}

/**
 * Parses a filename (e.g. "mina_panic.png", "hero-웃음.webp", "char_default.svg")
 * into a canonical preset key or sanitized custom expression key + display label.
 */
export function matchExpressionPresetFromFilename(filename: string): {
  key: string;
  label: string;
  matchedPreset: boolean;
} {
  const base = filename.replace(/\.[^.]+$/, "").trim();
  const segments = base.split(/[_\-\s]+/).filter(Boolean);
  const tail = (segments[segments.length - 1] ?? base).toLowerCase();

  for (const preset of EXPRESSION_PRESETS) {
    if (preset.aliases.some((alias) => alias.toLowerCase() === tail)) {
      return { key: preset.key, label: preset.label, matchedPreset: true };
    }
  }
  // Check if any segment matches a preset alias
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i]!.toLowerCase();
    for (const preset of EXPRESSION_PRESETS) {
      if (preset.aliases.some((alias) => alias.toLowerCase() === seg)) {
        return { key: preset.key, label: preset.label, matchedPreset: true };
      }
    }
  }

  const label = segments[segments.length - 1] ?? base;
  return {
    key: sanitizeAssetSlug(label),
    label,
    matchedPreset: false
  };
}

// ---------- Referential Integrity: Usages, Rename, Safe Delete, Unused ----------

export type AssetTarget =
  | { kind: "background"; id: string }
  | { kind: "cutscene"; id: string }
  | { kind: "audio"; id: string }
  | { kind: "character"; id: string }
  | { kind: "expression"; characterId: string; expressionId: string };

export interface AssetUsage {
  nodeId: string;
  nodeTitle: string;
  location: "stageSnapshot" | "beat";
  beatIndex?: number;
  field: string;
}

export function findAssetUsages(
  bundle: StoryBundle,
  target: AssetTarget
): AssetUsage[] {
  const usages: AssetUsage[] = [];

  // Map sceneRef -> referencing graph nodes
  const sceneToNodes = new Map<string, Array<{ id: string; title: string }>>();
  for (const node of bundle.graph.nodes) {
    if (node.type === "scene" || node.type === "ending") {
      const list = sceneToNodes.get(node.sceneRef) ?? [];
      list.push({ id: node.id, title: node.title });
      sceneToNodes.set(node.sceneRef, list);
    }

    if (node.type === "branch" && node.stageSnapshot) {
      const snap = node.stageSnapshot;
      if (target.kind === "background" && snap.bg === target.id) {
        usages.push({
          nodeId: node.id,
          nodeTitle: node.title,
          location: "stageSnapshot",
          field: "bg"
        });
      } else if (target.kind === "audio" && snap.bgm === target.id) {
        usages.push({
          nodeId: node.id,
          nodeTitle: node.title,
          location: "stageSnapshot",
          field: "bgm"
        });
      } else if (target.kind === "character" && snap.characters) {
        if (snap.characters.some((c) => c.id === target.id)) {
          usages.push({
            nodeId: node.id,
            nodeTitle: node.title,
            location: "stageSnapshot",
            field: "characters"
          });
        }
      } else if (target.kind === "expression" && snap.characters) {
        if (
          snap.characters.some(
            (c) =>
              c.id === target.characterId && c.expression === target.expressionId
          )
        ) {
          usages.push({
            nodeId: node.id,
            nodeTitle: node.title,
            location: "stageSnapshot",
            field: "characters"
          });
        }
      }
    }
  }

  for (const [sceneRef, scene] of Object.entries(bundle.scenes)) {
    const owners = sceneToNodes.get(sceneRef) ?? [{ id: sceneRef, title: scene.id }];
    scene.beats.forEach((beat, beatIndex) => {
      const hitFields: string[] = [];
      if (beat.type === "vn") {
        if (target.kind === "background" && beat.bg === target.id) {
          hitFields.push("bg");
        }
        if (target.kind === "audio") {
          if (beat.bgm === target.id) hitFields.push("bgm");
          if (beat.sfx === target.id) hitFields.push("sfx");
        }
        if (target.kind === "character") {
          if (beat.speakerCharacterId === target.id) hitFields.push("speakerCharacterId");
          if (beat.characters?.some((c) => c.id === target.id)) hitFields.push("characters");
        }
        if (target.kind === "expression") {
          if (
            beat.characters?.some(
              (c) =>
                c.id === target.characterId && c.expression === target.expressionId
            )
          ) {
            hitFields.push("characters");
          }
        }
      } else if (beat.type === "cutscene") {
        if (target.kind === "audio" && beat.sfx === target.id) {
          hitFields.push("sfx");
        }
        if (target.kind === "cutscene") {
          if (beat.mode === "fullscreen_cg" && beat.image === target.id) {
            hitFields.push("image");
          } else if (
            beat.mode === "panel_sequence" &&
            beat.panels.some((p) => p.image === target.id)
          ) {
            hitFields.push("panels");
          }
        }
      } else if (beat.type === "audio" && target.kind === "audio") {
        if (beat.bgm === target.id) hitFields.push("bgm");
        if (beat.sfx === target.id) hitFields.push("sfx");
      }

      for (const field of hitFields) {
        for (const owner of owners) {
          usages.push({
            nodeId: owner.id,
            nodeTitle: owner.title,
            location: "beat",
            beatIndex,
            field
          });
        }
      }
    });
  }

  return usages;
}

export function getDistinctUsageNodes(
  usages: AssetUsage[]
): Array<{ nodeId: string; nodeTitle: string }> {
  const seen = new Set<string>();
  const list: Array<{ nodeId: string; nodeTitle: string }> = [];
  for (const u of usages) {
    if (!seen.has(u.nodeId)) {
      seen.add(u.nodeId);
      list.push({ nodeId: u.nodeId, nodeTitle: u.nodeTitle });
    }
  }
  return list;
}

function mapScenes(
  scenes: Record<string, SceneFile>,
  mapBeat: (beat: Beat) => Beat
): Record<string, SceneFile> {
  const next: Record<string, SceneFile> = {};
  for (const [ref, scene] of Object.entries(scenes)) {
    next[ref] = {
      ...scene,
      beats: scene.beats.map(mapBeat)
    };
  }
  return next;
}

/**
 * Atomically renames an asset ID (or expression key) in `project.assets` and
 * cascades the rename across all `graph.nodes` (`stageSnapshot`) and `scenes/*.json`.
 */
export function renameAssetId(
  bundle: StoryBundle,
  target: AssetTarget,
  rawNewId: string
): { bundle: StoryBundle; renamed: boolean; error?: string } {
  const newId = sanitizeAssetSlug(rawNewId);
  if (!newId) {
    return { bundle, renamed: false, error: "새 ID가 비어 있습니다." };
  }

  const assets = bundle.project.assets;
  if (target.kind === "expression") {
    const char = assets.characters[target.characterId];
    if (!char || !char.expressions[target.expressionId]) {
      return { bundle, renamed: false, error: "대상 표정을 찾을 수 없습니다." };
    }
    if (target.expressionId === newId) return { bundle, renamed: false };
    if (char.expressions[newId]) {
      return { bundle, renamed: false, error: `표정 키 '${newId}'가 이미 존재합니다.` };
    }
    const nextExpressions = { ...char.expressions };
    nextExpressions[newId] = nextExpressions[target.expressionId]!;
    delete nextExpressions[target.expressionId];

    const nextChar: CharacterAsset = {
      ...char,
      defaultExpression:
        char.defaultExpression === target.expressionId
          ? newId
          : char.defaultExpression,
      expressions: nextExpressions
    };

    const nextBundle: StoryBundle = {
      ...bundle,
      project: {
        ...bundle.project,
        assets: {
          ...assets,
          characters: {
            ...assets.characters,
            [target.characterId]: nextChar
          }
        }
      },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((n) => {
          if (n.type !== "branch" || !n.stageSnapshot?.characters) return n;
          return {
            ...n,
            stageSnapshot: {
              ...n.stageSnapshot,
              characters: n.stageSnapshot.characters.map((c) =>
                c.id === target.characterId && c.expression === target.expressionId
                  ? { ...c, expression: newId }
                  : c
              )
            }
          };
        })
      },
      scenes: mapScenes(bundle.scenes, (beat) => {
        if (beat.type !== "vn" || !beat.characters) return beat;
        return {
          ...beat,
          characters: beat.characters.map((c) =>
            c.id === target.characterId && c.expression === target.expressionId
              ? { ...c, expression: newId }
              : c
          )
        };
      })
    };
    return { bundle: nextBundle, renamed: true };
  }

  if (target.id === newId) return { bundle, renamed: false };

  if (target.kind === "background") {
    if (!assets.backgrounds[target.id]) {
      return { bundle, renamed: false, error: "대상 배경을 찾을 수 없습니다." };
    }
    if (assets.backgrounds[newId]) {
      return { bundle, renamed: false, error: `배경 ID '${newId}'가 이미 존재합니다.` };
    }
    const nextBgs = { ...assets.backgrounds };
    nextBgs[newId] = nextBgs[target.id]!;
    delete nextBgs[target.id];
    return {
      renamed: true,
      bundle: {
        ...bundle,
        project: { ...bundle.project, assets: { ...assets, backgrounds: nextBgs } },
        graph: {
          ...bundle.graph,
          nodes: bundle.graph.nodes.map((n) =>
            n.type === "branch" && n.stageSnapshot?.bg === target.id
              ? { ...n, stageSnapshot: { ...n.stageSnapshot, bg: newId } }
              : n
          )
        },
        scenes: mapScenes(bundle.scenes, (beat) =>
          beat.type === "vn" && beat.bg === target.id ? { ...beat, bg: newId } : beat
        )
      }
    };
  }

  if (target.kind === "cutscene") {
    if (!assets.cutscenes[target.id]) {
      return { bundle, renamed: false, error: "대상 컷신 CG를 찾을 수 없습니다." };
    }
    if (assets.cutscenes[newId]) {
      return { bundle, renamed: false, error: `컷신 ID '${newId}'가 이미 존재합니다.` };
    }
    const nextCgs = { ...assets.cutscenes };
    nextCgs[newId] = nextCgs[target.id]!;
    delete nextCgs[target.id];
    const titleScreen =
      bundle.project.titleScreen?.image === target.id
        ? { ...bundle.project.titleScreen, image: newId }
        : bundle.project.titleScreen;
    return {
      renamed: true,
      bundle: {
        ...bundle,
        project: {
          ...bundle.project,
          ...(titleScreen ? { titleScreen } : {}),
          assets: { ...assets, cutscenes: nextCgs }
        },
        graph: bundle.graph,
        scenes: mapScenes(bundle.scenes, (beat) => {
          if (beat.type !== "cutscene") return beat;
          if (beat.mode === "fullscreen_cg" && beat.image === target.id) {
            return { ...beat, image: newId };
          }
          if (beat.mode === "panel_sequence") {
            return {
              ...beat,
              panels: beat.panels.map((p) =>
                p.image === target.id ? { ...p, image: newId } : p
              )
            };
          }
          return beat;
        })
      }
    };
  }

  if (target.kind === "audio") {
    if (!assets.audio[target.id]) {
      return { bundle, renamed: false, error: "대상 오디오를 찾을 수 없습니다." };
    }
    if (assets.audio[newId]) {
      return { bundle, renamed: false, error: `오디오 ID '${newId}'가 이미 존재합니다.` };
    }
    const nextAudio = { ...assets.audio };
    nextAudio[newId] = nextAudio[target.id]!;
    delete nextAudio[target.id];
    return {
      renamed: true,
      bundle: {
        ...bundle,
        project: { ...bundle.project, assets: { ...assets, audio: nextAudio } },
        graph: {
          ...bundle.graph,
          nodes: bundle.graph.nodes.map((n) =>
            n.type === "branch" && n.stageSnapshot?.bgm === target.id
              ? { ...n, stageSnapshot: { ...n.stageSnapshot, bgm: newId } }
              : n
          )
        },
        scenes: mapScenes(bundle.scenes, (beat) => {
          if (beat.type === "vn") {
            return {
              ...beat,
              bgm: beat.bgm === target.id ? newId : beat.bgm,
              sfx: beat.sfx === target.id ? newId : beat.sfx
            };
          }
          if (beat.type === "cutscene" && beat.sfx === target.id) {
            return { ...beat, sfx: newId };
          }
          if (beat.type === "audio") {
            return {
              ...beat,
              bgm: beat.bgm === target.id ? newId : beat.bgm,
              sfx: beat.sfx === target.id ? newId : beat.sfx
            };
          }
          return beat;
        })
      }
    };
  }

  // character
  if (!assets.characters[target.id]) {
    return { bundle, renamed: false, error: "대상 캐릭터를 찾을 수 없습니다." };
  }
  if (assets.characters[newId]) {
    return { bundle, renamed: false, error: `캐릭터 ID '${newId}'가 이미 존재합니다.` };
  }
  const nextChars = { ...assets.characters };
  nextChars[newId] = nextChars[target.id]!;
  delete nextChars[target.id];
  const oldCharNameKey = `character.${target.id}.name`;
  const newCharNameKey = `character.${newId}.name`;
  let nextLocales = bundle.locales;
  if (bundle.locales) {
    nextLocales = {};
    for (const [loc, table] of Object.entries(bundle.locales)) {
      if (oldCharNameKey in table) {
        const updatedTable = { ...table };
        updatedTable[newCharNameKey] = updatedTable[oldCharNameKey]!;
        delete updatedTable[oldCharNameKey];
        nextLocales[loc] = updatedTable;
      } else {
        nextLocales[loc] = table;
      }
    }
  }
  return {
    renamed: true,
    bundle: {
      ...bundle,
      project: { ...bundle.project, assets: { ...assets, characters: nextChars } },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((n) => {
          if (n.type !== "branch" || !n.stageSnapshot?.characters) return n;
          return {
            ...n,
            stageSnapshot: {
              ...n.stageSnapshot,
              characters: n.stageSnapshot.characters.map((c) =>
                c.id === target.id ? { ...c, id: newId } : c
              )
            }
          };
        })
      },
      scenes: mapScenes(bundle.scenes, (beat) => {
        if (beat.type !== "vn") return beat;
        return {
          ...beat,
          speakerCharacterId:
            beat.speakerCharacterId === target.id ? newId : beat.speakerCharacterId,
          characters: beat.characters?.map((c) =>
            c.id === target.id ? { ...c, id: newId } : c
          )
        };
      }),
      ...(nextLocales !== undefined ? { locales: nextLocales } : {})
    }
  };
}

/**
 * Safely deletes an asset (or expression) while cleaning up or migrating references:
 * - Expression: replaces references with the character's default expression key before deleting.
 * - Background/Audio/Character: clears references across scenes and branch stageSnapshots.
 * - Cutscene: removes from assets and replaces references with another available CG (if any).
 */
export function removeAssetSafe(
  bundle: StoryBundle,
  target: AssetTarget
): StoryBundle {
  const assets = bundle.project.assets;

  if (target.kind === "expression") {
    const char = assets.characters[target.characterId];
    if (!char || !char.expressions[target.expressionId]) return bundle;
    const nextExpressions = { ...char.expressions };
    delete nextExpressions[target.expressionId];
    const remainingKeys = Object.keys(nextExpressions);
    const fallbackKey =
      (char.defaultExpression && nextExpressions[char.defaultExpression]
        ? char.defaultExpression
        : nextExpressions.default
        ? "default"
        : remainingKeys[0]) ?? "default";

    return {
      ...bundle,
      project: {
        ...bundle.project,
        assets: {
          ...assets,
          characters: {
            ...assets.characters,
            [target.characterId]: {
              ...char,
              expressions: nextExpressions
            }
          }
        }
      },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((n) => {
          if (n.type !== "branch" || !n.stageSnapshot?.characters) return n;
          return {
            ...n,
            stageSnapshot: {
              ...n.stageSnapshot,
              characters: n.stageSnapshot.characters.map((c) =>
                c.id === target.characterId && c.expression === target.expressionId
                  ? { ...c, expression: fallbackKey }
                  : c
              )
            }
          };
        })
      },
      scenes: mapScenes(bundle.scenes, (beat) => {
        if (beat.type !== "vn" || !beat.characters) return beat;
        return {
          ...beat,
          characters: beat.characters.map((c) =>
            c.id === target.characterId && c.expression === target.expressionId
              ? { ...c, expression: fallbackKey }
              : c
          )
        };
      })
    };
  }

  if (target.kind === "background") {
    const nextBgs = { ...assets.backgrounds };
    delete nextBgs[target.id];
    return {
      ...bundle,
      project: { ...bundle.project, assets: { ...assets, backgrounds: nextBgs } },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((n) => {
          if (n.type !== "branch" || n.stageSnapshot?.bg !== target.id) return n;
          const nextSnap = { ...n.stageSnapshot };
          delete nextSnap.bg;
          return { ...(n as BranchNode), stageSnapshot: nextSnap };
        })
      },
      scenes: mapScenes(bundle.scenes, (beat) => {
        if (beat.type === "vn" && beat.bg === target.id) {
          const next = { ...beat };
          delete next.bg;
          return next;
        }
        return beat;
      })
    };
  }

  if (target.kind === "audio") {
    const nextAudio = { ...assets.audio };
    delete nextAudio[target.id];
    return {
      ...bundle,
      project: { ...bundle.project, assets: { ...assets, audio: nextAudio } },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((n) => {
          if (n.type !== "branch" || n.stageSnapshot?.bgm !== target.id) return n;
          const nextSnap = { ...n.stageSnapshot };
          delete nextSnap.bgm;
          return { ...(n as BranchNode), stageSnapshot: nextSnap };
        })
      },
      scenes: mapScenes(bundle.scenes, (beat) => {
        if (beat.type === "vn") {
          const next = { ...beat };
          if (next.bgm === target.id) delete next.bgm;
          if (next.sfx === target.id) delete next.sfx;
          return next;
        }
        if (beat.type === "cutscene" && beat.sfx === target.id) {
          const next = { ...beat };
          delete next.sfx;
          return next;
        }
        if (beat.type === "audio") {
          const next = { ...beat };
          if (next.bgm === target.id) delete next.bgm;
          if (next.sfx === target.id) delete next.sfx;
          return next;
        }
        return beat;
      })
    };
  }

  if (target.kind === "character") {
    const nextChars = { ...assets.characters };
    delete nextChars[target.id];
    const deadCharNameKey = `character.${target.id}.name`;
    let nextLocales = bundle.locales;
    if (bundle.locales) {
      nextLocales = {};
      for (const [loc, table] of Object.entries(bundle.locales)) {
        if (deadCharNameKey in table) {
          const updatedTable = { ...table };
          delete updatedTable[deadCharNameKey];
          nextLocales[loc] = updatedTable;
        } else {
          nextLocales[loc] = table;
        }
      }
    }
    return {
      ...bundle,
      project: { ...bundle.project, assets: { ...assets, characters: nextChars } },
      graph: {
        ...bundle.graph,
        nodes: bundle.graph.nodes.map((n) => {
          if (n.type !== "branch" || !n.stageSnapshot?.characters) return n;
          return {
            ...n,
            stageSnapshot: {
              ...n.stageSnapshot,
              characters: n.stageSnapshot.characters.filter((c) => c.id !== target.id)
            }
          };
        })
      },
      scenes: mapScenes(bundle.scenes, (beat) => {
        if (beat.type !== "vn") return beat;
        return {
          ...beat,
          speakerCharacterId:
            beat.speakerCharacterId === target.id ? undefined : beat.speakerCharacterId,
          characters: beat.characters?.filter((c) => c.id !== target.id)
        };
      }),
      ...(nextLocales !== undefined ? { locales: nextLocales } : {})
    };
  }

  // cutscene
  const nextCgs = { ...assets.cutscenes };
  delete nextCgs[target.id];
  const fallbackCg = Object.keys(nextCgs)[0];
  return {
    ...bundle,
    project: { ...bundle.project, assets: { ...assets, cutscenes: nextCgs } },
    graph: bundle.graph,
    scenes: mapScenes(bundle.scenes, (beat) => {
      if (beat.type !== "cutscene") return beat;
      if (beat.mode === "fullscreen_cg" && beat.image === target.id && fallbackCg) {
        return { ...beat, image: fallbackCg };
      }
      if (beat.mode === "panel_sequence" && fallbackCg) {
        return {
          ...beat,
          panels: beat.panels.map((p) =>
            p.image === target.id ? { ...p, image: fallbackCg } : p
          )
        };
      }
      return beat;
    })
  };
}

export interface UnusedAssetReport {
  backgrounds: Set<string>;
  characters: Set<string>;
  cutscenes: Set<string>;
  audio: Set<string>;
}

export function findUnusedAssets(bundle: StoryBundle): UnusedAssetReport {
  const { assets } = bundle.project;
  const backgrounds = new Set<string>();
  const characters = new Set<string>();
  const cutscenes = new Set<string>();
  const audio = new Set<string>();

  for (const id of Object.keys(assets.backgrounds)) {
    if (findAssetUsages(bundle, { kind: "background", id }).length === 0) {
      backgrounds.add(id);
    }
  }
  for (const id of Object.keys(assets.characters)) {
    if (findAssetUsages(bundle, { kind: "character", id }).length === 0) {
      characters.add(id);
    }
  }
  for (const id of Object.keys(assets.cutscenes)) {
    if (id === bundle.project.titleScreen?.image) continue;
    if (findAssetUsages(bundle, { kind: "cutscene", id }).length === 0) {
      cutscenes.add(id);
    }
  }
  for (const id of Object.keys(assets.audio)) {
    if (findAssetUsages(bundle, { kind: "audio", id }).length === 0) {
      audio.add(id);
    }
  }

  return { backgrounds, characters, cutscenes, audio };
}

// ---------- Export Tree-Shaking: Required Assets & Pruned Bundle ----------

export interface RequiredAssetsReport {
  usedSceneRefs: Set<string>;
  orphanSceneRefs: string[];
  usedBackgroundIds: Set<string>;
  usedCutsceneIds: Set<string>;
  usedAudioIds: Set<string>;
  usedCharacterIds: Set<string>;
  usedExpressionsByCharacter: Record<string, Set<string>>;
  requiredAssetFiles: string[];
  unusedAssetFiles: string[];
  totalRegisteredFiles: number;
}

/**
 * Computes the exact set of scenes, asset IDs, and physical media files actually
 * referenced by the story graph (including `stageSnapshot`, `onRetryFromGameOver`,
 * character default fallback expressions, VN/Cutscene/Audio beats).
 */
export function analyzeRequiredAssets(bundle: StoryBundle): RequiredAssetsReport {
  const usedSceneRefs = new Set<string>();
  const usedBackgroundIds = new Set<string>();
  const usedCutsceneIds = new Set<string>();
  const usedAudioIds = new Set<string>();
  const usedCharacterIds = new Set<string>();
  const usedExpressionsByCharacter: Record<string, Set<string>> = {};

  const markCharExpr = (charId: string, expr?: string) => {
    if (!bundle.project.assets.characters[charId]) return;
    usedCharacterIds.add(charId);
    const set = (usedExpressionsByCharacter[charId] ??= new Set<string>());
    const char = bundle.project.assets.characters[charId]!;
    const defKey = getCharacterDefaultExpressionKey(char);
    if (defKey) set.add(defKey);
    if (expr && char.expressions[expr]) {
      set.add(expr);
    }
  };

  for (const node of bundle.graph.nodes) {
    if (node.type === "scene") {
      usedSceneRefs.add(node.sceneRef);
    } else if (node.type === "ending") {
      usedSceneRefs.add(node.sceneRef);
      if (node.onRetryFromGameOver?.sceneRef) {
        usedSceneRefs.add(node.onRetryFromGameOver.sceneRef);
      }
    } else if (node.type === "branch") {
      if (node.onRetryFromGameOver?.sceneRef) {
        usedSceneRefs.add(node.onRetryFromGameOver.sceneRef);
      }
      const snap = node.stageSnapshot;
      if (snap) {
        if (snap.bg && bundle.project.assets.backgrounds[snap.bg]) {
          usedBackgroundIds.add(snap.bg);
        }
        if (snap.bgm && bundle.project.assets.audio[snap.bgm]) {
          usedAudioIds.add(snap.bgm);
        }
        if (snap.characters) {
          for (const c of snap.characters) {
            markCharExpr(c.id, c.expression);
          }
        }
      }
    }
  }

  const titleImage = bundle.project.titleScreen?.image;
  if (titleImage && bundle.project.assets.cutscenes[titleImage]) {
    usedCutsceneIds.add(titleImage);
  }

  for (const sceneRef of usedSceneRefs) {
    const scene = bundle.scenes[sceneRef];
    if (!scene) continue;
    for (const beat of scene.beats) {
      if (beat.type === "vn") {
        if (beat.bg && bundle.project.assets.backgrounds[beat.bg]) {
          usedBackgroundIds.add(beat.bg);
        }
        if (beat.bgm && bundle.project.assets.audio[beat.bgm]) {
          usedAudioIds.add(beat.bgm);
        }
        if (beat.sfx && bundle.project.assets.audio[beat.sfx]) {
          usedAudioIds.add(beat.sfx);
        }
        if (beat.speakerCharacterId && bundle.project.assets.characters[beat.speakerCharacterId]) {
          markCharExpr(beat.speakerCharacterId);
        }
        if (beat.characters) {
          for (const c of beat.characters) {
            markCharExpr(c.id, c.expression);
          }
        }
      } else if (beat.type === "cutscene") {
        if (beat.sfx && bundle.project.assets.audio[beat.sfx]) {
          usedAudioIds.add(beat.sfx);
        }
        if (beat.mode === "fullscreen_cg") {
          if (bundle.project.assets.cutscenes[beat.image]) {
            usedCutsceneIds.add(beat.image);
          }
        } else if (beat.mode === "panel_sequence") {
          for (const p of beat.panels) {
            if (bundle.project.assets.cutscenes[p.image]) {
              usedCutsceneIds.add(p.image);
            }
          }
        }
      } else if (beat.type === "audio") {
        if (beat.bgm && bundle.project.assets.audio[beat.bgm]) {
          usedAudioIds.add(beat.bgm);
        }
        if (beat.sfx && bundle.project.assets.audio[beat.sfx]) {
          usedAudioIds.add(beat.sfx);
        }
      }
    }
  }

  const normalizeRel = (p: string) => p.replace(/^\/+/, "").replace(/\\/g, "/");
  const isPhysicalFile = (p: string) =>
    Boolean(p) && !p.startsWith("synth:") && !/^https?:\/\//i.test(p) && !p.startsWith("data:");

  const requiredFilesSet = new Set<string>();
  const allRegisteredFilesSet = new Set<string>();
  const { assets } = bundle.project;

  for (const [id, entry] of Object.entries(assets.backgrounds)) {
    const p = getImageAssetPath(entry);
    if (p && isPhysicalFile(p)) {
      const norm = normalizeRel(p);
      allRegisteredFilesSet.add(norm);
      if (usedBackgroundIds.has(id)) requiredFilesSet.add(norm);
    }
  }
  for (const [id, entry] of Object.entries(assets.cutscenes)) {
    const p = getImageAssetPath(entry);
    if (p && isPhysicalFile(p)) {
      const norm = normalizeRel(p);
      allRegisteredFilesSet.add(norm);
      if (usedCutsceneIds.has(id)) requiredFilesSet.add(norm);
    }
  }
  for (const [charId, char] of Object.entries(assets.characters)) {
    const usedExprs = usedExpressionsByCharacter[charId];
    for (const [exprKey, entry] of Object.entries(char.expressions)) {
      const p = getImageAssetPath(entry);
      if (p && isPhysicalFile(p)) {
        const norm = normalizeRel(p);
        allRegisteredFilesSet.add(norm);
        if (usedExprs?.has(exprKey)) requiredFilesSet.add(norm);
      }
    }
  }
  for (const [id, entry] of Object.entries(assets.audio)) {
    for (const src of getAudioAssetSources(entry)) {
      if (isPhysicalFile(src)) {
        const norm = normalizeRel(src);
        allRegisteredFilesSet.add(norm);
        if (usedAudioIds.has(id)) requiredFilesSet.add(norm);
      }
    }
  }

  const requiredAssetFiles = [...requiredFilesSet].sort();
  const unusedAssetFiles = [...allRegisteredFilesSet]
    .filter((f) => !requiredFilesSet.has(f))
    .sort();
  const orphanSceneRefs = Object.keys(bundle.scenes)
    .filter((ref) => !usedSceneRefs.has(ref))
    .sort();

  return {
    usedSceneRefs,
    orphanSceneRefs,
    usedBackgroundIds,
    usedCutsceneIds,
    usedAudioIds,
    usedCharacterIds,
    usedExpressionsByCharacter,
    requiredAssetFiles,
    unusedAssetFiles,
    totalRegisteredFiles: allRegisteredFilesSet.size
  };
}

/**
 * Produces a clean, minimal `StoryBundle` containing ONLY scenes and asset
 * registry entries actually referenced by the story graph.
 */
export function pruneBundleForExport(bundle: StoryBundle): {
  bundle: StoryBundle;
  report: RequiredAssetsReport;
} {
  const report = analyzeRequiredAssets(bundle);
  const { assets } = bundle.project;

  const backgrounds: typeof assets.backgrounds = {};
  for (const id of report.usedBackgroundIds) {
    if (assets.backgrounds[id]) backgrounds[id] = assets.backgrounds[id]!;
  }

  const cutscenes: typeof assets.cutscenes = {};
  for (const id of report.usedCutsceneIds) {
    if (assets.cutscenes[id]) cutscenes[id] = assets.cutscenes[id]!;
  }

  const audio: typeof assets.audio = {};
  for (const id of report.usedAudioIds) {
    if (assets.audio[id]) audio[id] = assets.audio[id]!;
  }

  const characters: typeof assets.characters = {};
  for (const charId of report.usedCharacterIds) {
    const orig = assets.characters[charId];
    if (!orig) continue;
    const usedExprs = report.usedExpressionsByCharacter[charId] ?? new Set<string>();
    const expressions: typeof orig.expressions = {};
    for (const exprKey of usedExprs) {
      if (orig.expressions[exprKey]) {
        expressions[exprKey] = orig.expressions[exprKey]!;
      }
    }
    characters[charId] = {
      ...orig,
      expressions
    };
  }

  const scenes: Record<string, SceneFile> = {};
  const usedSceneIds = new Set<string>();
  for (const ref of [...report.usedSceneRefs].sort()) {
    if (bundle.scenes[ref]) {
      scenes[ref] = bundle.scenes[ref]!;
      usedSceneIds.add(bundle.scenes[ref]!.id);
    }
  }

  let prunedLocales: StoryBundle["locales"] | undefined;
  if (bundle.locales && Object.keys(bundle.locales).length > 0) {
    prunedLocales = {};
    for (const locale of Object.keys(bundle.locales).sort()) {
      const table = bundle.locales[locale]!;
      const prunedTable: Record<string, string> = {};
      for (const key of Object.keys(table).sort()) {
        if (key.startsWith("scene.")) {
          const sceneId = key.slice("scene.".length).split(".")[0];
          if (sceneId && !usedSceneIds.has(sceneId)) continue;
        } else if (key.startsWith("character.")) {
          const charId = key.slice("character.".length).split(".")[0];
          if (charId && !report.usedCharacterIds.has(charId)) continue;
        }
        prunedTable[key] = table[key]!;
      }
      prunedLocales[locale] = prunedTable;
    }
  }

  return {
    bundle: {
      project: {
        ...bundle.project,
        assets: {
          backgrounds,
          characters,
          cutscenes,
          audio
        }
      },
      graph: bundle.graph,
      scenes,
      ...(prunedLocales ? { locales: prunedLocales } : {})
    },
    report
  };
}
