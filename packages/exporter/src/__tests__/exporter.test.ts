import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync } from "fflate";
import { addLocaleToBundle, removeLocaleFromBundle, validateBundle } from "@branchcut/core";
import {
  createNewProjectInWorkspace,
  exportProject,
  listWorkspaceProjects,
  loadProjectFromDir,
  saveAssetFileToProjectDir,
  saveProjectToDir,
  deleteProjectInWorkspace,
  walkFilesRelative
} from "../index.js";

function makeTempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "branchcut-exporter-test-"));
}

describe("@branchcut/exporter", () => {
  it("creates independent game folders, lists projects, and tree-shakes unused assets & orphan scenes on clean web export", () => {
    const tmp = makeTempWorkspace();
    try {
      const projectsRoot = path.join(tmp, "projects");
      const exportsRoot = path.join(tmp, "exports");

      // 1. Create a fresh independent project
      const created = createNewProjectInWorkspace(
        projectsRoot,
        "mini-game",
        "테스트 미니 게임"
      );
      expect(created.bundle.graph.chapters?.map((chapter) => chapter.id)).toEqual(["ch_01"]);
      expect(created.bundle.graph.nodes.map((node) => node.id)).toEqual(["scene_01"]);
      expect(created.bundle.graph.nodes[0]?.chapterId).toBe("ch_01");
      expect(validateBundle(created.bundle).errors.map((issue) => issue.code)).toContain("BROKEN_NODE_REF");
      expect(() => exportProject({ target: "web", projectDir: created.dirPath, outputDir: path.join(exportsRoot, "incomplete", "web") })).toThrow(/Export blocked/);

      // 2. Add 1 used background + 1 unused background + 1 unreferenced stray file on disk + 1 orphan scene
      saveAssetFileToProjectDir(
        created.dirPath,
        "assets/bg/used_room.svg",
        new TextEncoder().encode("<svg>used</svg>")
      );
      saveAssetFileToProjectDir(
        created.dirPath,
        "assets/bg/unused_room.svg",
        new TextEncoder().encode("<svg>unused</svg>")
      );
      saveAssetFileToProjectDir(
        created.dirPath,
        "assets/bg/stray_unregistered.svg",
        new TextEncoder().encode("<svg>stray</svg>")
      );

      const updated = structuredClone(created.bundle);
      updated.project.titleScreen = { showExtra: false };
      updated.graph.nodes.push({ id: "end_01", type: "ending", title: "Ending", chapterId: "ch_01", endingType: "ending", endingCode: "END_01", sceneRef: "scenes/end_01.json" });
      updated.graph.nodes[0] = { ...updated.graph.nodes[0]!, nextNodeId: "end_01" };
      updated.scenes["scenes/end_01.json"] = { schemaVersion: "0.2.0", id: "end_01", beats: [{ type: "vn", speaker: null, text: "End" }] };
      updated.project.assets.backgrounds = {
        bg_used: { path: "assets/bg/used_room.svg", label: "사용 배경" },
        bg_unused: { path: "assets/bg/unused_room.svg", label: "미사용 배경" }
      };
      updated.scenes["scenes/scene_01.json"]!.beats = [
        { type: "vn", bg: "bg_used", speaker: null, text: "사용된 배경만 내보내기!" }
      ];
      updated.scenes["scenes/orphan_draft.json"] = {
        schemaVersion: "0.2.0",
        id: "orphan_draft",
        beats: [{ type: "vn", speaker: null, text: "고아 씬" }]
      };
      saveProjectToDir(created.dirPath, updated);

      // 3. Multi-project discovery
      const listed = listWorkspaceProjects(projectsRoot);
      expect(listed).toHaveLength(1);
      expect(listed[0]!.id).toBe("mini-game");
      expect(listed[0]!.title).toBe("테스트 미니 게임");

      // 4. Clean Web Standalone export + ZIP
      const outDir = path.join(exportsRoot, "mini-game", "web");
      const res = exportProject({
        target: "web",
        projectDir: created.dirPath,
        outputDir: outDir,
        createZip: true
      });

      expect(res.validation.valid).toBe(true);
      expect(res.assetReport.requiredAssetFiles).toEqual(["assets/bg/used_room.svg"]);
      expect(res.assetReport.unusedAssetFiles).toEqual(["assets/bg/unused_room.svg"]);
      expect(res.assetReport.orphanSceneRefs).toEqual(["scenes/orphan_draft.json"]);
      expect(res.missingAssetFiles).toEqual([]);

      // 5. Strict clean output check: ONLY 5 essential files!
      const outFiles = walkFilesRelative(outDir);
      expect(outFiles).toEqual([
        "assets/bg/used_room.svg",
        "index.html",
        "runtime.css",
        "runtime.js",
        "story-data.js"
      ]);

      // Must NOT contain raw project.json, graph.json, scenes/, unused/stray SVGs, or editor files
      expect(outFiles.some((f) => f.endsWith("project.json"))).toBe(false);
      expect(outFiles.some((f) => f.endsWith("graph.json"))).toBe(false);
      expect(outFiles.some((f) => f.startsWith("scenes/"))).toBe(false);
      expect(outFiles.includes("assets/bg/unused_room.svg")).toBe(false);
      expect(outFiles.includes("assets/bg/stray_unregistered.svg")).toBe(false);

      // 6. Verify story-data.js pruned orphan scene & unused background metadata
      const storyScript = fs.readFileSync(path.join(outDir, "story-data.js"), "utf8");
      expect(storyScript).toContain("window.__BRANCHCUT_BUNDLE__=");
      expect(storyScript).toContain('"titleScreen":{"showExtra":false}');
      expect(storyScript).not.toContain("orphan_draft");
      expect(storyScript).not.toContain("bg_unused");
      expect(storyScript).toContain("bg_used");

      // 7. Verify ZIP matches exact clean file set
      expect(res.zipPath && fs.existsSync(res.zipPath)).toBe(true);
      const unzipped = unzipSync(fs.readFileSync(res.zipPath!));
      expect(Object.keys(unzipped).sort()).toEqual(outFiles);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  it("deletes a project folder for good, never anything outside projects/", () => {
    const tmp = makeTempWorkspace();
    try {
      const projectsRoot = path.join(tmp, "projects");
      createNewProjectInWorkspace(projectsRoot, "keep-me", "Keep");
      const doomed = createNewProjectInWorkspace(projectsRoot, "old-game", "Old");
      fs.mkdirSync(path.join(doomed.dirPath, ".git"));
      fs.writeFileSync(path.join(doomed.dirPath, ".git", "HEAD"), "ref: refs/heads/master\n");
      // git object files are read-only, which blocks naive deletes on Windows
      const objectFile = path.join(doomed.dirPath, ".git", "obj");
      fs.writeFileSync(objectFile, "x");
      fs.chmodSync(objectFile, 0o444);

      const { deletedPath } = deleteProjectInWorkspace(projectsRoot, "old-game");
      expect(deletedPath).toBe(doomed.dirPath);
      expect(fs.existsSync(doomed.dirPath)).toBe(false);
      expect(fs.readdirSync(projectsRoot)).toEqual(["keep-me"]);
      expect(listWorkspaceProjects(projectsRoot).map((p) => p.id)).toEqual(["keep-me"]);

      expect(() => deleteProjectInWorkspace(projectsRoot, "old-game")).toThrow(/does not exist/);
      expect(() => deleteProjectInWorkspace(projectsRoot, "../keep-me")).toThrow(/Invalid project id/);
      expect(() => deleteProjectInWorkspace(projectsRoot, "")).toThrow(/Invalid project id/);
      expect(fs.existsSync(path.join(projectsRoot, "keep-me", "project.json"))).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("persists locales/*.json round-trip, deletes removed locales on disk, and embeds pruned locales in web export", () => {
    const tmp = makeTempWorkspace();
    try {
      const projectsRoot = path.join(tmp, "projects");
      const exportsRoot = path.join(tmp, "exports");
      const created = createNewProjectInWorkspace(projectsRoot, "i18n-game", "야간 탈출");

      const updated = structuredClone(created.bundle);
      updated.project.assets.characters = {
        used_hero: { name: "주인공", expressions: { default: "assets/char/hero.svg" } },
        unused_npc: { name: "미사용", expressions: { default: "assets/char/npc.svg" } }
      };
      updated.graph.nodes.push({
        id: "end_01",
        type: "ending",
        title: "엔딩",
        chapterId: "ch_01",
        endingType: "ending",
        endingCode: "END_01",
        sceneRef: "scenes/end_01.json"
      });
      updated.graph.nodes[0] = { ...updated.graph.nodes[0]!, nextNodeId: "end_01" };
      updated.scenes["scenes/scene_01.json"]!.beats = [
        {
          type: "vn",
          speaker: "주인공",
          speakerCharacterId: "used_hero",
          characters: [{ id: "used_hero", expression: "default", slot: "center" }],
          text: "안녕!"
        }
      ];
      updated.scenes["scenes/end_01.json"] = {
        schemaVersion: "0.2.0",
        id: "end_01",
        beats: [{ type: "vn", speaker: null, text: "끝!" }]
      };
      updated.scenes["scenes/orphan_01.json"] = {
        schemaVersion: "0.2.0",
        id: "orphan_01",
        beats: [{ type: "vn", speaker: null, text: "고아 씬" }]
      };

      const withEn = addLocaleToBundle(updated, "en-US", {
        "project.title": "Night Escape",
        "character.used_hero.name": "Hero",
        "character.unused_npc.name": "Unused NPC",
        "scene.scene_01.b0.text": "Hello!",
        "scene.orphan_01.b0.text": "Orphan line"
      });
      withEn.project.defaultLocale = "en-US";
      saveProjectToDir(created.dirPath, withEn);

      const enFile = path.join(created.dirPath, "locales", "en-US.json");
      expect(fs.existsSync(enFile)).toBe(true);

      const loaded = loadProjectFromDir(created.dirPath);
      expect(loaded.bundle.locales?.["en-US"]?.["project.title"]).toBe("Night Escape");

      const outDir = path.join(exportsRoot, "i18n-game", "web");
      exportProject({
        target: "web",
        projectDir: created.dirPath,
        outputDir: outDir
      });
      const indexHtml = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
      expect(indexHtml).toContain('<html lang="en">');
      expect(indexHtml).toContain("<title>Night Escape</title>");
      const storyScript = fs.readFileSync(path.join(outDir, "story-data.js"), "utf8");
      expect(storyScript).toContain('"locales":{"en-US":');
      expect(storyScript).toContain('"project.title":"Night Escape"');
      expect(storyScript).toContain('"character.used_hero.name":"Hero"');
      expect(storyScript).not.toContain("unused_npc");
      expect(storyScript).not.toContain("orphan_01");

      // Removing locale deletes locales/en-US.json and empty locales/ dir
      const stripped = removeLocaleFromBundle(loaded.bundle, "en-US");
      saveProjectToDir(created.dirPath, stripped);
      expect(fs.existsSync(enFile)).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
