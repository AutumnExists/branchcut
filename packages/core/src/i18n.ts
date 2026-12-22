import type {
  Beat,
  LocaleTable,
  LocaleTables,
  SceneFile,
  StoryBundle
} from "./types.js";

export const LOCALE_CODE_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function isValidLocaleCode(code: string): boolean {
  return LOCALE_CODE_RE.test(code.trim());
}

export const COMMON_LOCALES: ReadonlyArray<{ code: string; label: string }> = [
  { code: "ko-KR", label: "한국어 (ko-KR)" },
  { code: "en-US", label: "English (en-US)" },
  { code: "ja-JP", label: "日本語 (ja-JP)" },
  { code: "zh-CN", label: "简体中文 (zh-CN)" },
  { code: "zh-TW", label: "繁體中文 (zh-TW)" },
  { code: "es-ES", label: "Español (es-ES)" },
  { code: "fr-FR", label: "Français (fr-FR)" }
];

export function getLocaleDisplayName(locale: string): string {
  const exact = COMMON_LOCALES.find(
    (entry) => entry.code.toLowerCase() === locale.toLowerCase()
  );
  if (exact) return exact.label;
  const lang = locale.split("-")[0]?.toLowerCase();
  if (lang === "ko") return `한국어 (${locale})`;
  if (lang === "en") return `English (${locale})`;
  if (lang === "ja") return `日本語 (${locale})`;
  if (lang === "zh") return `中文 (${locale})`;
  return locale;
}

export function getAvailableLocales(bundle: StoryBundle): string[] {
  const base = bundle.project.locale;
  const extras = Object.keys(bundle.locales ?? {})
    .filter((code) => code !== base)
    .sort();
  return [base, ...extras];
}

export function getDefaultLocale(bundle: StoryBundle): string {
  const available = getAvailableLocales(bundle);
  const def = bundle.project.defaultLocale;
  return def && available.includes(def) ? def : bundle.project.locale;
}

export function getBeatKey(beat: Beat, index: number): string {
  return beat.id ?? `b${index}`;
}

export const textKeys = {
  projectTitle: (): string => "project.title",
  characterName: (charId: string): string => `character.${charId}.name`,
  chapterTitle: (chapterId: string): string => `chapter.${chapterId}.title`,
  chapterSummary: (chapterId: string): string => `chapter.${chapterId}.summary`,
  nodeTitle: (nodeId: string): string => `node.${nodeId}.title`,
  branchPrompt: (nodeId: string): string => `node.${nodeId}.prompt`,
  choiceText: (nodeId: string, choiceId: string): string =>
    `node.${nodeId}.choice.${choiceId}.text`,
  choiceLockedHint: (nodeId: string, choiceId: string): string =>
    `node.${nodeId}.choice.${choiceId}.lockedHint`,
  beatSpeaker: (sceneId: string, beat: Beat, beatIndex: number): string =>
    `scene.${sceneId}.${getBeatKey(beat, beatIndex)}.speaker`,
  beatText: (sceneId: string, beat: Beat, beatIndex: number): string =>
    `scene.${sceneId}.${getBeatKey(beat, beatIndex)}.text`,
  beatCaption: (sceneId: string, beat: Beat, beatIndex: number): string =>
    `scene.${sceneId}.${getBeatKey(beat, beatIndex)}.caption`,
  panelCaption: (
    sceneId: string,
    beat: Beat,
    beatIndex: number,
    panelIndex: number
  ): string =>
    `scene.${sceneId}.${getBeatKey(beat, beatIndex)}.panel.${panelIndex}.caption`
};

export interface TranslatableEntry {
  key: string;
  baseText: string;
  scope: "project" | "character" | "chapter" | "node" | "scene";
  contextId: string;
  field: string;
}

function hasText(value: string | null | undefined): value is string {
  return typeof value === "string" && value.length > 0;
}

export function collectTranslatableEntries(bundle: StoryBundle): TranslatableEntry[] {
  const entries: TranslatableEntry[] = [];

  entries.push({
    key: textKeys.projectTitle(),
    baseText: bundle.project.title,
    scope: "project",
    contextId: bundle.project.id,
    field: "title"
  });

  const charIds = Object.keys(bundle.project.assets.characters).sort();
  for (const charId of charIds) {
    const char = bundle.project.assets.characters[charId]!;
    entries.push({
      key: textKeys.characterName(charId),
      baseText: char.name,
      scope: "character",
      contextId: charId,
      field: "name"
    });
  }

  for (const chapter of bundle.graph.chapters ?? []) {
    entries.push({
      key: textKeys.chapterTitle(chapter.id),
      baseText: chapter.title,
      scope: "chapter",
      contextId: chapter.id,
      field: "title"
    });
    if (hasText(chapter.summary)) {
      entries.push({
        key: textKeys.chapterSummary(chapter.id),
        baseText: chapter.summary,
        scope: "chapter",
        contextId: chapter.id,
        field: "summary"
      });
    }
  }

  for (const node of bundle.graph.nodes) {
    entries.push({
      key: textKeys.nodeTitle(node.id),
      baseText: node.title,
      scope: "node",
      contextId: node.id,
      field: "title"
    });
    if (node.type === "branch") {
      entries.push({
        key: textKeys.branchPrompt(node.id),
        baseText: node.prompt,
        scope: "node",
        contextId: node.id,
        field: "prompt"
      });
      for (const choice of node.choices) {
        entries.push({
          key: textKeys.choiceText(node.id, choice.id),
          baseText: choice.text,
          scope: "node",
          contextId: `${node.id}:${choice.id}`,
          field: "choice.text"
        });
        if (hasText(choice.lockedHint)) {
          entries.push({
            key: textKeys.choiceLockedHint(node.id, choice.id),
            baseText: choice.lockedHint,
            scope: "node",
            contextId: `${node.id}:${choice.id}`,
            field: "choice.lockedHint"
          });
        }
      }
    }
  }

  const sceneRefs = Object.keys(bundle.scenes).sort();
  for (const sceneRef of sceneRefs) {
    const scene = bundle.scenes[sceneRef]!;
    scene.beats.forEach((beat, beatIndex) => {
      if (beat.type === "vn") {
        const linkedChar = beat.speakerCharacterId
          ? bundle.project.assets.characters[beat.speakerCharacterId]
          : undefined;
        if (hasText(beat.speaker) && (!linkedChar || beat.speaker !== linkedChar.name)) {
          entries.push({
            key: textKeys.beatSpeaker(scene.id, beat, beatIndex),
            baseText: beat.speaker,
            scope: "scene",
            contextId: scene.id,
            field: `b${beatIndex}.speaker`
          });
        }
        if (hasText(beat.text)) {
          entries.push({
            key: textKeys.beatText(scene.id, beat, beatIndex),
            baseText: beat.text,
            scope: "scene",
            contextId: scene.id,
            field: `b${beatIndex}.text`
          });
        }
      } else if (beat.type === "cutscene") {
        if (beat.mode === "fullscreen_cg") {
          if (hasText(beat.caption)) {
            entries.push({
              key: textKeys.beatCaption(scene.id, beat, beatIndex),
              baseText: beat.caption,
              scope: "scene",
              contextId: scene.id,
              field: `b${beatIndex}.caption`
            });
          }
        } else if (beat.mode === "panel_sequence") {
          beat.panels.forEach((panel, panelIndex) => {
            if (hasText(panel.caption)) {
              entries.push({
                key: textKeys.panelCaption(scene.id, beat, beatIndex, panelIndex),
                baseText: panel.caption,
                scope: "scene",
                contextId: scene.id,
                field: `b${beatIndex}.panel.${panelIndex}.caption`
              });
            }
          });
        }
      }
    });
  }

  return entries;
}

function pickLocalized(
  table: LocaleTable,
  key: string,
  fallback: string
): string;
function pickLocalized(
  table: LocaleTable,
  key: string,
  fallback: string | undefined
): string | undefined;
function pickLocalized(
  table: LocaleTable,
  key: string,
  fallback: string | undefined
): string | undefined {
  const val = table[key];
  return typeof val === "string" && val.length > 0 ? val : fallback;
}

/**
 * Returns a localized view of `bundle` for `locale`, keeping all graph IDs,
 * scene/beat indices, parameters, and asset references intact.
 */
export function resolveLocalizedBundle(
  bundle: StoryBundle,
  locale: string
): StoryBundle {
  const table = bundle.locales?.[locale];
  if (locale === bundle.project.locale && !table) {
    return bundle;
  }
  const activeTable: LocaleTable = table ?? {};

  const localizedCharacters: typeof bundle.project.assets.characters = {};
  for (const [charId, char] of Object.entries(bundle.project.assets.characters)) {
    localizedCharacters[charId] = {
      ...char,
      name: pickLocalized(activeTable, textKeys.characterName(charId), char.name)
    };
  }

  const localizedChapters = bundle.graph.chapters?.map((chapter) => ({
    ...chapter,
    title: pickLocalized(activeTable, textKeys.chapterTitle(chapter.id), chapter.title),
    ...(chapter.summary !== undefined
      ? {
          summary: pickLocalized(
            activeTable,
            textKeys.chapterSummary(chapter.id),
            chapter.summary
          )
        }
      : {})
  }));

  const localizedNodes = bundle.graph.nodes.map((node) => {
    const title = pickLocalized(activeTable, textKeys.nodeTitle(node.id), node.title);
    if (node.type === "branch") {
      return {
        ...node,
        title,
        prompt: pickLocalized(activeTable, textKeys.branchPrompt(node.id), node.prompt),
        choices: node.choices.map((choice) => ({
          ...choice,
          text: pickLocalized(
            activeTable,
            textKeys.choiceText(node.id, choice.id),
            choice.text
          ),
          ...(choice.lockedHint !== undefined
            ? {
                lockedHint: pickLocalized(
                  activeTable,
                  textKeys.choiceLockedHint(node.id, choice.id),
                  choice.lockedHint
                )
              }
            : {})
        }))
      };
    }
    return { ...node, title };
  });

  const localizedScenes: Record<string, SceneFile> = {};
  for (const [sceneRef, scene] of Object.entries(bundle.scenes)) {
    localizedScenes[sceneRef] = {
      ...scene,
      beats: scene.beats.map((beat, beatIndex) => {
        if (beat.type === "vn") {
          const overrideSpeaker =
            activeTable[textKeys.beatSpeaker(scene.id, beat, beatIndex)];
          let speaker = beat.speaker;
          if (typeof overrideSpeaker === "string" && overrideSpeaker.length > 0) {
            speaker = overrideSpeaker;
          } else if (beat.speakerCharacterId) {
            const baseChar =
              bundle.project.assets.characters[beat.speakerCharacterId];
            const locChar = localizedCharacters[beat.speakerCharacterId];
            if (
              baseChar &&
              locChar &&
              (!beat.speaker || beat.speaker === baseChar.name)
            ) {
              speaker = locChar.name;
            }
          }
          return {
            ...beat,
            speaker,
            text: pickLocalized(
              activeTable,
              textKeys.beatText(scene.id, beat, beatIndex),
              beat.text
            )
          };
        }
        if (beat.type === "cutscene") {
          if (beat.mode === "fullscreen_cg") {
            if (beat.caption === undefined) return beat;
            return {
              ...beat,
              caption: pickLocalized(
                activeTable,
                textKeys.beatCaption(scene.id, beat, beatIndex),
                beat.caption
              )
            };
          }
          if (beat.mode === "panel_sequence") {
            return {
              ...beat,
              panels: beat.panels.map((panel, panelIndex) =>
                panel.caption === undefined
                  ? panel
                  : {
                      ...panel,
                      caption: pickLocalized(
                        activeTable,
                        textKeys.panelCaption(scene.id, beat, beatIndex, panelIndex),
                        panel.caption
                      )
                    }
              )
            };
          }
        }
        return beat;
      })
    };
  }

  return {
    ...bundle,
    project: {
      ...bundle.project,
      locale,
      title: pickLocalized(
        activeTable,
        textKeys.projectTitle(),
        bundle.project.title
      ),
      assets: {
        ...bundle.project.assets,
        characters: localizedCharacters
      }
    },
    graph: {
      ...bundle.graph,
      ...(localizedChapters !== undefined ? { chapters: localizedChapters } : {}),
      nodes: localizedNodes
    },
    scenes: localizedScenes
  };
}

export function setLocaleEntryValue(
  bundle: StoryBundle,
  locale: string,
  key: string,
  value: string | undefined
): StoryBundle {
  const existingTable = bundle.locales?.[locale] ?? {};
  const nextTable: LocaleTable = { ...existingTable };
  if (value === undefined || value === "") {
    delete nextTable[key];
  } else {
    nextTable[key] = value;
  }
  return {
    ...bundle,
    locales: {
      ...(bundle.locales ?? {}),
      [locale]: nextTable
    }
  };
}

export function addLocaleToBundle(
  bundle: StoryBundle,
  locale: string,
  initialTable: LocaleTable = {}
): StoryBundle {
  return {
    ...bundle,
    locales: {
      ...(bundle.locales ?? {}),
      [locale]: { ...(bundle.locales?.[locale] ?? {}), ...initialTable }
    }
  };
}

export function removeLocaleFromBundle(
  bundle: StoryBundle,
  locale: string
): StoryBundle {
  const clearsDefault = bundle.project.defaultLocale === locale;
  const hasLocaleEntry = Boolean(bundle.locales && locale in bundle.locales);
  if (!hasLocaleEntry && !clearsDefault) return bundle;

  let nextProject = bundle.project;
  if (clearsDefault) {
    const restProject = { ...bundle.project };
    delete restProject.defaultLocale;
    nextProject = restProject;
  }

  if (!hasLocaleEntry) {
    return { ...bundle, project: nextProject };
  }

  const nextLocales: LocaleTables = { ...bundle.locales! };
  delete nextLocales[locale];
  if (Object.keys(nextLocales).length === 0) {
    const rest = { ...bundle, project: nextProject };
    delete rest.locales;
    return rest;
  }
  return { ...bundle, project: nextProject, locales: nextLocales };
}

export function getLocaleCoverage(
  bundle: StoryBundle,
  locale: string
): { translated: number; total: number; percent: number } {
  const entries = collectTranslatableEntries(bundle);
  const total = entries.length;
  if (total === 0) return { translated: 0, total: 0, percent: 100 };
  if (locale === bundle.project.locale && !bundle.locales?.[locale]) {
    return { translated: total, total, percent: 100 };
  }
  const table = bundle.locales?.[locale] ?? {};
  let translated = 0;
  for (const entry of entries) {
    const val = table[entry.key];
    if (typeof val === "string" && val.length > 0) translated++;
  }
  return {
    translated,
    total,
    percent: Math.round((translated / total) * 100)
  };
}

const BEAT_SUFFIX_FIELDS = ["speaker", "text", "caption"] as const;

/**
 * Remaps positional `scene.<sceneId>.b<index>.*` keys across every locale table when beats
 * are inserted, reordered, or deleted. Preserves explicit `beat.id` keys untouched.
 */
export function remapSceneBeatLocaleKeys(
  locales: LocaleTables | undefined,
  sceneId: string,
  oldBeats: Beat[],
  newBeats: Beat[]
): LocaleTables | undefined {
  if (!locales || Object.keys(locales).length === 0) return locales;

  const prefix = `scene.${sceneId}.`;
  const oldIndexToNewIndex = new Map<number, number>();
  newBeats.forEach((beat, newIdx) => {
    const oldIdx = oldBeats.indexOf(beat);
    if (oldIdx >= 0 && !beat.id) {
      oldIndexToNewIndex.set(oldIdx, newIdx);
    }
  });

  const positionalRe = new RegExp(
    `^scene\\.${sceneId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.b(\\d+)\\.(.+)$`
  );

  let anyChanged = false;
  const nextLocales: LocaleTables = {};

  for (const [locale, table] of Object.entries(locales)) {
    const nextTable: LocaleTable = {};
    let tableChanged = false;

    for (const [key, value] of Object.entries(table)) {
      if (!key.startsWith(prefix)) {
        nextTable[key] = value;
        continue;
      }
      const match = key.match(positionalRe);
      if (!match) {
        // Explicit beat.id key — keep as-is unless that beat id was removed
        const explicitMatch = key.slice(prefix.length).split(".")[0];
        const stillExists =
          explicitMatch !== undefined &&
          newBeats.some((b) => b.id === explicitMatch);
        if (stillExists) {
          nextTable[key] = value;
        } else {
          tableChanged = true;
        }
        continue;
      }
      const oldIdx = Number(match[1]);
      const tail = match[2]!;
      const newIdx = oldIndexToNewIndex.get(oldIdx);
      if (newIdx === undefined) {
        tableChanged = true;
        continue;
      }
      // Also drop fields that no longer apply if beat type changed (identity check already ensures same beat)
      const isKnownTail =
        BEAT_SUFFIX_FIELDS.includes(tail as (typeof BEAT_SUFFIX_FIELDS)[number]) ||
        /^panel\.\d+\.caption$/.test(tail);
      if (!isKnownTail) {
        nextTable[`${prefix}b${newIdx}.${tail}`] = value;
      } else {
        nextTable[`${prefix}b${newIdx}.${tail}`] = value;
      }
      if (newIdx !== oldIdx) tableChanged = true;
    }

    if (tableChanged) anyChanged = true;
    nextLocales[locale] = nextTable;
  }

  return anyChanged ? nextLocales : locales;
}

export function sortLocaleTable(table: LocaleTable): LocaleTable {
  const sorted: LocaleTable = {};
  for (const key of Object.keys(table).sort()) {
    sorted[key] = table[key]!;
  }
  return sorted;
}

/**
 * Extracts a flat `LocaleTable` by aligning a structurally identical translated `StoryBundle`
 * (e.g. a previously forked language project) against the base `StoryBundle`.
 */
export function extractLocaleTableFromPairedBundle(
  baseBundle: StoryBundle,
  translatedBundle: StoryBundle
): LocaleTable {
  const raw: LocaleTable = {};
  const put = (key: string, val: string | null | undefined) => {
    if (typeof val === "string" && val.length > 0) {
      raw[key] = val;
    }
  };

  put(textKeys.projectTitle(), translatedBundle.project.title);

  for (const charId of Object.keys(baseBundle.project.assets.characters)) {
    const trChar = translatedBundle.project.assets.characters[charId];
    if (trChar) {
      put(textKeys.characterName(charId), trChar.name);
    }
  }

  const trChapterMap = new Map(
    (translatedBundle.graph.chapters ?? []).map((ch) => [ch.id, ch])
  );
  for (const ch of baseBundle.graph.chapters ?? []) {
    const trCh = trChapterMap.get(ch.id);
    if (!trCh) continue;
    put(textKeys.chapterTitle(ch.id), trCh.title);
    if (hasText(ch.summary)) {
      put(textKeys.chapterSummary(ch.id), trCh.summary);
    }
  }

  const trNodeMap = new Map(
    translatedBundle.graph.nodes.map((n) => [n.id, n])
  );
  for (const node of baseBundle.graph.nodes) {
    const trNode = trNodeMap.get(node.id);
    if (!trNode) continue;
    put(textKeys.nodeTitle(node.id), trNode.title);
    if (node.type === "branch" && trNode.type === "branch") {
      put(textKeys.branchPrompt(node.id), trNode.prompt);
      const trChoiceMap = new Map(trNode.choices.map((c) => [c.id, c]));
      for (const choice of node.choices) {
        const trChoice = trChoiceMap.get(choice.id);
        if (!trChoice) continue;
        put(textKeys.choiceText(node.id, choice.id), trChoice.text);
        if (hasText(choice.lockedHint)) {
          put(textKeys.choiceLockedHint(node.id, choice.id), trChoice.lockedHint);
        }
      }
    }
  }

  for (const [sceneRef, baseScene] of Object.entries(baseBundle.scenes)) {
    const trScene = translatedBundle.scenes[sceneRef];
    if (!trScene) continue;
    baseScene.beats.forEach((baseBeat, beatIndex) => {
      const trBeat = trScene.beats[beatIndex];
      if (!trBeat || trBeat.type !== baseBeat.type) return;

      if (baseBeat.type === "vn" && trBeat.type === "vn") {
        const baseLinkedChar = baseBeat.speakerCharacterId
          ? baseBundle.project.assets.characters[baseBeat.speakerCharacterId]
          : undefined;
        const trLinkedChar = trBeat.speakerCharacterId
          ? translatedBundle.project.assets.characters[trBeat.speakerCharacterId]
          : undefined;
        const isBaseAutoSpeaker =
          Boolean(baseLinkedChar) && baseBeat.speaker === baseLinkedChar!.name;
        const isTrAutoSpeaker =
          Boolean(trLinkedChar) && trBeat.speaker === trLinkedChar!.name;
        if (hasText(trBeat.speaker) && !(isBaseAutoSpeaker && isTrAutoSpeaker)) {
          put(
            textKeys.beatSpeaker(baseScene.id, baseBeat, beatIndex),
            trBeat.speaker
          );
        }
        if (hasText(baseBeat.text)) {
          put(textKeys.beatText(baseScene.id, baseBeat, beatIndex), trBeat.text);
        }
      } else if (baseBeat.type === "cutscene" && trBeat.type === "cutscene") {
        if (
          baseBeat.mode === "fullscreen_cg" &&
          trBeat.mode === "fullscreen_cg"
        ) {
          if (hasText(baseBeat.caption)) {
            put(
              textKeys.beatCaption(baseScene.id, baseBeat, beatIndex),
              trBeat.caption
            );
          }
        } else if (
          baseBeat.mode === "panel_sequence" &&
          trBeat.mode === "panel_sequence"
        ) {
          baseBeat.panels.forEach((basePanel, panelIndex) => {
            const trPanel = trBeat.panels[panelIndex];
            if (trPanel && hasText(basePanel.caption)) {
              put(
                textKeys.panelCaption(
                  baseScene.id,
                  baseBeat,
                  beatIndex,
                  panelIndex
                ),
                trPanel.caption
              );
            }
          });
        }
      }
    });
  }

  return sortLocaleTable(raw);
}
