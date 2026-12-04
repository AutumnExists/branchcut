import { describe, expect, it } from "vitest";
import {
  findAssetUsages,
  findUnusedAssets,
  migrateBundle,
  matchExpressionPresetFromFilename,
  removeAssetSafe,
  renameAssetId,
  resolveCharacterExpressionPath,
  validateBundle,
  type StoryBundle
} from "../index.js";

function makeBundle(): StoryBundle {
  return {
    project: {
      schemaVersion: "0.1.0",
      id: "asset-test",
      title: "Asset Integrity Test",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: {
        backgrounds: {
          bg_hall: { path: "assets/bg/hall.svg", label: "복도", tags: ["3층"] },
          bg_unused: { path: "assets/bg/unused.svg", label: "미사용 배경", tags: ["기타"] }
        },
        characters: {
          mina: {
            name: "미나",
            themeColor: "#38bdf8",
            scale: 1.1,
            offsetY: -10,
            defaultExpression: "default",
            expressions: {
              default: { path: "assets/char/mina_default.svg", label: "기본" },
              panic: { path: "assets/char/mina_panic.svg", label: "당황" },
              smile: { path: "assets/char/mina_smile.svg", label: "미소" }
            }
          }
        },
        cutscenes: {
          cg_1: { path: "assets/cg/cg1.svg", label: "컷신 1" },
          cg_2: { path: "assets/cg/cg2.svg", label: "컷신 2" }
        },
        audio: {
          bgm_1: { src: ["synth:alarm"], label: "경보", kind: "bgm" },
          sfx_1: { src: ["synth:snap"], label: "파단", kind: "sfx" }
        }
      },
      variables: {}
    },
    graph: {
      schemaVersion: "0.1.0",
      startNodeId: "s1",
      nodes: [
        { id: "s1", type: "scene", title: "장면1", sceneRef: "scenes/s1.json", nextNodeId: "b1" },
        {
          id: "b1",
          type: "branch",
          title: "분기1",
          prompt: "?",
          stageSnapshot: {
            bg: "bg_hall",
            bgm: "bgm_1",
            characters: [{ id: "mina", expression: "panic", slot: "center" }]
          },
          choices: [{ id: "c1", text: "진행", targetNodeId: "e1" }]
        },
        {
          id: "e1",
          type: "ending",
          endingType: "ending",
          endingCode: "END_1",
          title: "엔딩",
          sceneRef: "scenes/e1.json"
        }
      ]
    },
    scenes: {
      "scenes/s1.json": {
        id: "s1",
        beats: [
          {
            type: "vn",
            bg: "bg_hall",
            bgm: "bgm_1",
            speaker: "미나",
            speakerCharacterId: "mina",
            characters: [{ id: "mina", expression: "panic", slot: "left" }],
            text: "위험해!"
          }
        ]
      },
      "scenes/e1.json": {
        id: "e1",
        beats: [
          {
            type: "cutscene",
            mode: "fullscreen_cg",
            image: "cg_1",
            transition: "fade",
            sfx: "sfx_1"
          }
        ]
      }
    }
  };
}

describe("@branchcut/core asset registry & referential integrity", () => {
  it("finds usages across scenes and branch stageSnapshots and identifies unused assets", () => {
    const b = makeBundle();
    const bgUsages = findAssetUsages(b, { kind: "background", id: "bg_hall" });
    expect(bgUsages.map((u) => u.nodeId).sort()).toEqual(["b1", "s1"]);

    const exprUsages = findAssetUsages(b, {
      kind: "expression",
      characterId: "mina",
      expressionId: "panic"
    });
    expect(exprUsages.map((u) => u.nodeId).sort()).toEqual(["b1", "s1"]);

    const unused = findUnusedAssets(b);
    expect(unused.backgrounds.has("bg_unused")).toBe(true);
    expect(unused.backgrounds.has("bg_hall")).toBe(false);
    expect(unused.cutscenes.has("cg_2")).toBe(true);
    expect(unused.characters.has("mina")).toBe(false);
  });

  it("atomically renames character, expression, and background IDs across entire bundle", () => {
    let b = makeBundle();
    const r1 = renameAssetId(b, { kind: "background", id: "bg_hall" }, "bg_corridor_3f");
    expect(r1.renamed).toBe(true);
    b = r1.bundle;

    const r2 = renameAssetId(b, { kind: "character", id: "mina" }, "hero_mina");
    expect(r2.renamed).toBe(true);
    b = r2.bundle;

    const r3 = renameAssetId(
      b,
      { kind: "expression", characterId: "hero_mina", expressionId: "panic" },
      "shocked"
    );
    expect(r3.renamed).toBe(true);
    b = r3.bundle;

    expect(validateBundle(b).valid).toBe(true);
    expect(b.scenes["scenes/s1.json"]?.beats[0]).toMatchObject({
      bg: "bg_corridor_3f",
      speakerCharacterId: "hero_mina",
      characters: [{ id: "hero_mina", expression: "shocked", slot: "left" }]
    });
    const branch = b.graph.nodes[1];
    expect(branch?.type === "branch" && branch.stageSnapshot?.bg).toBe("bg_corridor_3f");
    expect(branch?.type === "branch" && branch.stageSnapshot?.characters?.[0]).toEqual({
      id: "hero_mina",
      expression: "shocked",
      slot: "center"
    });
  });

  it("safely deletes used expression by migrating all references to default", () => {
    const b = makeBundle();
    const next = removeAssetSafe(b, {
      kind: "expression",
      characterId: "mina",
      expressionId: "panic"
    });
    expect(next.project.assets.characters.mina?.expressions.panic).toBeUndefined();
    expect(validateBundle(next).valid).toBe(true);
    expect(next.scenes["scenes/s1.json"]?.beats[0]).toMatchObject({
      characters: [{ id: "mina", expression: "default", slot: "left" }]
    });
    const branch = next.graph.nodes[1];
    expect(branch?.type === "branch" && branch.stageSnapshot?.characters?.[0]?.expression).toBe(
      "default"
    );
  });

  it("falls back to default expression at runtime when expression key is missing", () => {
    const b = makeBundle();
    const char = b.project.assets.characters.mina!;
    expect(resolveCharacterExpressionPath(char, "panic")).toBe("assets/char/mina_panic.svg");
    expect(resolveCharacterExpressionPath(char, "nonexistent_expr")).toBe(
      "assets/char/mina_default.svg"
    );
  });

  it("matches batch-imported expression filenames to canonical presets (EN & KR)", () => {
    expect(matchExpressionPresetFromFilename("mina_default.png")).toMatchObject({
      key: "default",
      label: "기본",
      matchedPreset: true
    });
    expect(matchExpressionPresetFromFilename("mina_당황.webp")).toMatchObject({
      key: "panic",
      label: "당황",
      matchedPreset: true
    });
    expect(matchExpressionPresetFromFilename("hero-laugh.png")).toMatchObject({
      key: "laugh",
      label: "크게웃기",
      matchedPreset: true
    });
    expect(matchExpressionPresetFromFilename("mina_angry_glare.png")).toMatchObject({
      key: "glare",
      matchedPreset: false
    });
  });

  it("keeps planning metadata while renaming a referenced asset", () => {
    const bundle = makeBundle();
    bundle.project.assets.backgrounds.bg_hall = { path: "assets/bg/hall.svg", label: "Hall", description: "Opening backdrop" };
    bundle.project.assets.characters.mina = { ...bundle.project.assets.characters.mina!, role: "Lead", description: "Night shift engineer" };
    const migrated = migrateBundle(bundle);
    const renamed = renameAssetId(migrated, { kind: "background", id: "bg_hall" }, "bg_opening");
    expect(renamed.renamed).toBe(true);
    expect(renamed.bundle.project.assets.backgrounds.bg_opening).toMatchObject({ description: "Opening backdrop" });
    expect(renamed.bundle.project.assets.characters.mina).toMatchObject({ role: "Lead", description: "Night shift engineer" });
    expect(validateBundle(renamed.bundle).errors).toEqual([]);
  });
});
