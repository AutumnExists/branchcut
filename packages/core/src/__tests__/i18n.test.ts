import { describe, expect, it } from "vitest";
import {
  ProjectConfigSchema,
  addLocaleToBundle,
  collectTranslatableEntries,
  extractLocaleTableFromPairedBundle,
  getAvailableLocales,
  getDefaultLocale,
  getLocaleCoverage,
  migrateBundle,
  pruneBundleForExport,
  remapSceneBeatLocaleKeys,
  removeAssetSafe,
  removeLocaleFromBundle,
  renameAssetId,
  resolveLocalizedBundle,
  setLocaleEntryValue,
  textKeys,
  type Beat,
  type StoryBundle
} from "../index.js";

function makeSampleBundle(): StoryBundle {
  return migrateBundle({
    project: {
      schemaVersion: "0.2.0",
      id: "i18n-sample",
      title: "야간 탈출",
      locale: "ko-KR",
      assets: {
        backgrounds: {
          bg_hall: "assets/bg/hall.png"
        },
        characters: {
          park: {
            name: "박 대리",
            expressions: { default: "assets/char/park.png" }
          },
          unused_bot: {
            name: "미사용 봇",
            expressions: { default: "assets/char/bot.png" }
          }
        },
        cutscenes: {
          cg_door: "assets/cg/door.png"
        },
        audio: {}
      },
      variables: {}
    },
    graph: {
      schemaVersion: "0.2.0",
      startNodeId: "n_intro",
      chapters: [
        {
          id: "ch_01",
          title: "1장",
          summary: "프롤로그 요약",
          position: { x: 0, y: 0 }
        }
      ],
      nodes: [
        {
          id: "n_intro",
          type: "scene",
          title: "복도 진입",
          chapterId: "ch_01",
          sceneRef: "scenes/s_intro.json",
          nextNodeId: "n_branch"
        },
        {
          id: "n_branch",
          type: "branch",
          title: "갈림길",
          chapterId: "ch_01",
          prompt: "어디로 갈까?",
          choices: [
            {
              id: "c_left",
              text: "왼쪽 문",
              targetNodeId: "n_end",
              lockedHint: "열쇠 필요"
            }
          ]
        },
        {
          id: "n_end",
          type: "ending",
          title: "탈출 성공",
          chapterId: "ch_01",
          endingType: "ending",
          endingCode: "END_1",
          sceneRef: "scenes/s_end.json"
        }
      ]
    },
    scenes: {
      "scenes/s_intro.json": {
        schemaVersion: "0.2.0",
        id: "s_intro",
        beats: [
          {
            type: "vn",
            bg: "bg_hall",
            speaker: "박 대리",
            speakerCharacterId: "park",
            characters: [{ id: "park", expression: "default", slot: "center" }],
            text: "여긴 어디지?"
          },
          {
            type: "vn",
            speaker: "수상한 목소리",
            speakerCharacterId: "park",
            text: "어서 나와."
          },
          {
            type: "cutscene",
            mode: "fullscreen_cg",
            image: "cg_door",
            transition: "fade",
            caption: "굳게 닫힌 철문"
          },
          {
            type: "cutscene",
            mode: "panel_sequence",
            transition: "fade",
            panels: [
              { image: "cg_door", layout: "top", caption: "첫 번째 컷" },
              { image: "cg_door", layout: "bottom" }
            ]
          }
        ]
      },
      "scenes/s_end.json": {
        schemaVersion: "0.2.0",
        id: "s_end",
        beats: [{ type: "vn", speaker: null, text: "밖으로 나왔다." }]
      },
      "scenes/s_orphan.json": {
        schemaVersion: "0.2.0",
        id: "s_orphan",
        beats: [{ type: "vn", speaker: null, text: "고아 씬 대사" }]
      }
    }
  });
}

describe("core i18n", () => {
  it("lists available locales, collects translatable entries, and skips redundant linked character speakers", () => {
    const base = makeSampleBundle();
    expect(getAvailableLocales(base)).toEqual(["ko-KR"]);

    const withLocales = addLocaleToBundle(base, "en-US", {
      [textKeys.projectTitle()]: "Night Escape"
    });
    expect(getAvailableLocales(withLocales)).toEqual(["ko-KR", "en-US"]);

    const entries = collectTranslatableEntries(withLocales);
    const keys = entries.map((e) => e.key);
    expect(keys).toContain("project.title");
    expect(keys).toContain("character.park.name");
    expect(keys).toContain("chapter.ch_01.title");
    expect(keys).toContain("chapter.ch_01.summary");
    expect(keys).toContain("node.n_branch.prompt");
    expect(keys).toContain("node.n_branch.choice.c_left.text");
    expect(keys).toContain("node.n_branch.choice.c_left.lockedHint");
    // beat 0 has speaker === characters.park.name -> omitted from redundant keys
    expect(keys).not.toContain("scene.s_intro.b0.speaker");
    // beat 1 has custom speaker override != characters.park.name -> included
    expect(keys).toContain("scene.s_intro.b1.speaker");
    expect(keys).toContain("scene.s_intro.b2.caption");
    expect(keys).toContain("scene.s_intro.b3.panel.0.caption");
    expect(keys).not.toContain("scene.s_intro.b3.panel.1.caption");
  });

  it("resolves localized bundle with speaker fallback to localized character name and preserves structure", () => {
    let bundle = makeSampleBundle();
    bundle = addLocaleToBundle(bundle, "en-US", {
      [textKeys.projectTitle()]: "Night Escape",
      [textKeys.characterName("park")]: "Sam Park",
      [textKeys.chapterTitle("ch_01")]: "Chapter 1",
      [textKeys.nodeTitle("n_branch")]: "Crossroad",
      [textKeys.branchPrompt("n_branch")]: "Where to?",
      [textKeys.choiceText("n_branch", "c_left")]: "Left Door",
      [textKeys.choiceLockedHint("n_branch", "c_left")]: "Needs key",
      "scene.s_intro.b0.text": "Where am I?",
      "scene.s_intro.b1.speaker": "Strange Voice",
      "scene.s_intro.b1.text": "Come out.",
      "scene.s_intro.b2.caption": "Locked iron door",
      "scene.s_intro.b3.panel.0.caption": "First panel"
    });

    // Base locale without override returns exact same reference
    expect(resolveLocalizedBundle(bundle, "ko-KR")).toBe(bundle);

    const en = resolveLocalizedBundle(bundle, "en-US");
    expect(en.project.locale).toBe("en-US");
    expect(en.project.title).toBe("Night Escape");
    expect(en.project.assets.characters.park?.name).toBe("Sam Park");
    expect(en.graph.chapters?.[0]?.title).toBe("Chapter 1");
    expect(en.graph.chapters?.[0]?.summary).toBe("프롤로그 요약"); // falls back to base
    const branchNode = en.graph.nodes[1]!;
    expect(branchNode.type).toBe("branch");
    if (branchNode.type === "branch") {
      expect(branchNode.prompt).toBe("Where to?");
      expect(branchNode.choices[0]?.text).toBe("Left Door");
      expect(branchNode.choices[0]?.lockedHint).toBe("Needs key");
    }

    const intro = en.scenes["scenes/s_intro.json"]!;
    const b0 = intro.beats[0]!;
    const b1 = intro.beats[1]!;
    if (b0.type === "vn" && b1.type === "vn") {
      // Speaker auto-derived from localized character name!
      expect(b0.speaker).toBe("Sam Park");
      expect(b0.text).toBe("Where am I?");
      // Custom speaker override
      expect(b1.speaker).toBe("Strange Voice");
      expect(b1.text).toBe("Come out.");
    }
    const b2 = intro.beats[2]!;
    if (b2.type === "cutscene" && b2.mode === "fullscreen_cg") {
      expect(b2.caption).toBe("Locked iron door");
    }
    const b3 = intro.beats[3]!;
    if (b3.type === "cutscene" && b3.mode === "panel_sequence") {
      expect(b3.panels[0]?.caption).toBe("First panel");
    }
  });

  it("sets/removes locale entries and computes coverage", () => {
    let bundle = makeSampleBundle();
    bundle = setLocaleEntryValue(bundle, "en-US", "project.title", "Night Escape");
    const cov1 = getLocaleCoverage(bundle, "en-US");
    expect(cov1.translated).toBe(1);
    expect(cov1.total).toBeGreaterThan(5);

    bundle = setLocaleEntryValue(bundle, "en-US", "project.title", "");
    expect(bundle.locales?.["en-US"]).toEqual({});

    bundle = removeLocaleFromBundle(bundle, "en-US");
    expect(bundle.locales).toBeUndefined();
  });

  it("remaps positional beat keys on insert, reorder, delete, and preserves explicit beat.id", () => {
    const b0: Beat = { type: "vn", speaker: null, text: "Line 0" };
    const b1: Beat = { id: "beat_fixed", type: "vn", speaker: null, text: "Line 1" };
    const b2: Beat = { type: "vn", speaker: null, text: "Line 2" };
    const oldBeats = [b0, b1, b2];
    const newBeat: Beat = { type: "vn", speaker: null, text: "Inserted" };
    // Delete b0, insert newBeat at 0, move b2 before b1
    const newBeats = [newBeat, b2, b1];

    const locales = {
      "en-US": {
        "scene.s1.b0.text": "T0",
        "scene.s1.beat_fixed.text": "T1",
        "scene.s1.b2.text": "T2",
        "scene.s1.b2.speaker": "Narrator",
        "scene.other.b0.text": "Other"
      }
    };

    const remapped = remapSceneBeatLocaleKeys(locales, "s1", oldBeats, newBeats);
    expect(remapped?.["en-US"]).toEqual({
      "scene.s1.beat_fixed.text": "T1",
      "scene.s1.b1.text": "T2",
      "scene.s1.b1.speaker": "Narrator",
      "scene.other.b0.text": "Other"
    });
  });

  it("extracts locale table from paired translated bundle", () => {
    const ko = makeSampleBundle();
    const en = resolveLocalizedBundle(
      addLocaleToBundle(ko, "en-US", {
        [textKeys.projectTitle()]: "Night Escape",
        [textKeys.characterName("park")]: "Sam",
        "scene.s_intro.b0.text": "Where am I?",
        "scene.s_intro.b1.speaker": "Eerie Voice",
        "scene.s_intro.b1.text": "Come out."
      }),
      "en-US"
    );
    // Strip locales from paired bundle to mimic separate project
    delete en.locales;

    const extracted = extractLocaleTableFromPairedBundle(ko, en);
    expect(extracted["project.title"]).toBe("Night Escape");
    expect(extracted["character.park.name"]).toBe("Sam");
    expect(extracted["scene.s_intro.b0.text"]).toBe("Where am I?");
    // Redundant speaker for b0 (Sam === park.name) omitted, override on b1 kept
    expect(extracted["scene.s_intro.b0.speaker"]).toBeUndefined();
    expect(extracted["scene.s_intro.b1.speaker"]).toBe("Eerie Voice");
  });

  it("preserves locales across migrateBundle, renameAssetId, removeAssetSafe, and prunes on export", () => {
    let bundle = makeSampleBundle();
    bundle = addLocaleToBundle(bundle, "en-US", {
      [textKeys.projectTitle()]: "Night Escape",
      [textKeys.characterName("park")]: "Sam Park",
      [textKeys.characterName("unused_bot")]: "Unused Bot",
      "scene.s_intro.b0.text": "Where am I?",
      "scene.s_orphan.b0.text": "Orphan text"
    });

    const migrated = migrateBundle(bundle);
    expect(migrated.locales?.["en-US"]?.["project.title"]).toBe("Night Escape");

    const renamed = renameAssetId(migrated, { kind: "character", id: "park" }, "sam");
    expect(renamed.renamed).toBe(true);
    expect(renamed.bundle.locales?.["en-US"]?.["character.sam.name"]).toBe("Sam Park");
    expect(renamed.bundle.locales?.["en-US"]?.["character.park.name"]).toBeUndefined();

    const pruned = pruneBundleForExport(renamed.bundle);
    expect(pruned.bundle.locales?.["en-US"]).toEqual({
      "character.sam.name": "Sam Park",
      "project.title": "Night Escape",
      "scene.s_intro.b0.text": "Where am I?"
    });

    const removed = removeAssetSafe(renamed.bundle, { kind: "character", id: "sam" });
    expect(removed.locales?.["en-US"]?.["character.sam.name"]).toBeUndefined();
    expect(removed.locales?.["en-US"]?.["project.title"]).toBe("Night Escape");
  });

  it("resolves defaultLocale, clears dangling defaultLocale on removal, and parses showSettings", () => {
    const base = makeSampleBundle();
    expect(getDefaultLocale(base)).toBe("ko-KR");

    // Stale defaultLocale not in available locales falls back to project.locale
    const stale = { ...base, project: { ...base.project, defaultLocale: "ja-JP" } };
    expect(getDefaultLocale(stale)).toBe("ko-KR");

    // Valid defaultLocale in added locales is honored
    const withEn = addLocaleToBundle(base, "en-US", { [textKeys.projectTitle()]: "Night Escape" });
    const withDefault = {
      ...withEn,
      project: {
        ...withEn.project,
        defaultLocale: "en-US",
        titleScreen: { showExtra: true, showSettings: false }
      }
    };
    const parsedProject = ProjectConfigSchema.parse(withDefault.project);
    expect(parsedProject.defaultLocale).toBe("en-US");
    expect(parsedProject.titleScreen?.showSettings).toBe(false);
    expect(getDefaultLocale(withDefault)).toBe("en-US");

    // Removing the default locale clears project.defaultLocale
    const cleaned = removeLocaleFromBundle(withDefault, "en-US");
    expect(cleaned.project.defaultLocale).toBeUndefined();
    expect(getDefaultLocale(cleaned)).toBe("ko-KR");
  });
});
