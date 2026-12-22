import fs from "node:fs";
import path from "node:path";
import {
  isValidLocaleCode,
  migrateBundle,
  serializeDeterministicJson,
  sortLocaleTable,
  type LocaleTable,
  type StoryBundle
} from "@branchcut/core";
import type { WorkspaceProjectSummary } from "./types.js";

const PROJECT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function sanitizeProjectId(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || `game-${Date.now().toString(36).slice(-4)}`;
}

export function assertSafeProjectId(id: string): string {
  if (!PROJECT_ID_RE.test(id)) {
    throw new Error(
      `Invalid project id '${id}'. Use lowercase letters, digits, hyphens, or underscores.`
    );
  }
  return id;
}

export function resolveSafeChildPath(baseDir: string, relPath: string): string {
  const cleanRel = relPath.replace(/^\/+/, "").replace(/\\/g, "/");
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, cleanRel);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error(`Unsafe path traversal rejected: '${relPath}'`);
  }
  return resolvedTarget;
}

export function walkFilesRelative(rootDir: string, prefix = ""): string[] {
  if (!fs.existsSync(rootDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFilesRelative(full, rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results.sort();
}

export function listWorkspaceProjects(projectsRoot: string): WorkspaceProjectSummary[] {
  if (!fs.existsSync(projectsRoot)) return [];
  const summaries: WorkspaceProjectSummary[] = [];

  for (const entry of fs.readdirSync(projectsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (!PROJECT_ID_RE.test(entry.name)) continue;
    const dirPath = path.join(projectsRoot, entry.name);
    const projectFile = path.join(dirPath, "project.json");
    const graphFile = path.join(dirPath, "graph.json");
    if (!fs.existsSync(projectFile) || !fs.existsSync(graphFile)) continue;

    try {
      const project = JSON.parse(fs.readFileSync(projectFile, "utf8")) as {
        id?: string;
        title?: string;
      };
      const graph = JSON.parse(fs.readFileSync(graphFile, "utf8")) as {
        nodes?: Array<{ type?: string; endingType?: string }>;
      };
      const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
      const scenesDir = path.join(dirPath, "scenes");
      const sceneCount = fs.existsSync(scenesDir)
        ? fs.readdirSync(scenesDir).filter((f) => f.endsWith(".json")).length
        : 0;
      const assetsDir = path.join(dirPath, "assets");
      const assetFileCount = walkFilesRelative(assetsDir).length;
      const stat = fs.statSync(graphFile);

      summaries.push({
        id: entry.name,
        title: project.title || entry.name,
        dirPath,
        nodeCount: nodes.length,
        sceneCount,
        endingCount: nodes.filter(
          (n) => n.type === "ending" && n.endingType === "ending"
        ).length,
        gameOverCount: nodes.filter(
          (n) => n.type === "ending" && n.endingType === "game_over"
        ).length,
        assetFileCount,
        updatedAt: stat.mtime.toISOString()
      });
    } catch {
      // Skip malformed folders cleanly
    }
  }

  return summaries.sort((a, b) => a.id.localeCompare(b.id));
}

export function loadProjectFromDir(projectDir: string): {
  bundle: StoryBundle;
  assetSizes: Record<string, number>;
} {
  const projectFile = path.join(projectDir, "project.json");
  const graphFile = path.join(projectDir, "graph.json");
  if (!fs.existsSync(projectFile) || !fs.existsSync(graphFile)) {
    throw new Error(
      `Project folder '${projectDir}' must contain both project.json and graph.json.`
    );
  }

  const project = JSON.parse(fs.readFileSync(projectFile, "utf8"));
  const graph = JSON.parse(fs.readFileSync(graphFile, "utf8"));
  const scenes: Record<string, unknown> = {};

  const scenesDir = path.join(projectDir, "scenes");
  if (fs.existsSync(scenesDir)) {
    for (const file of fs.readdirSync(scenesDir)) {
      if (!file.endsWith(".json")) continue;
      scenes[`scenes/${file}`] = JSON.parse(
        fs.readFileSync(path.join(scenesDir, file), "utf8")
      );
    }
  }

  const locales: Record<string, Record<string, string>> = {};
  const localesDir = path.join(projectDir, "locales");
  if (fs.existsSync(localesDir)) {
    for (const file of fs.readdirSync(localesDir).sort()) {
      if (!file.endsWith(".json")) continue;
      const code = file.slice(0, -".json".length);
      if (!isValidLocaleCode(code)) continue;
      locales[code] = JSON.parse(
        fs.readFileSync(path.join(localesDir, file), "utf8")
      ) as Record<string, string>;
    }
  }

  const assetSizes: Record<string, number> = {};
  const assetsDir = path.join(projectDir, "assets");
  for (const rel of walkFilesRelative(assetsDir, "assets")) {
    const full = resolveSafeChildPath(projectDir, rel);
    assetSizes[rel] = fs.statSync(full).size;
  }

  return {
    bundle: migrateBundle({
      project,
      graph,
      scenes,
      ...(Object.keys(locales).length > 0 ? { locales } : {})
    }),
    assetSizes
  };
}

export function saveProjectToDir(projectDir: string, bundle: StoryBundle): void {
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(
    path.join(projectDir, "project.json"),
    serializeDeterministicJson(bundle.project),
    "utf8"
  );
  fs.writeFileSync(
    path.join(projectDir, "graph.json"),
    serializeDeterministicJson(bundle.graph),
    "utf8"
  );

  const scenesDir = path.join(projectDir, "scenes");
  fs.mkdirSync(scenesDir, { recursive: true });

  const writtenSceneFiles = new Set<string>();
  for (const [sceneRef, scene] of Object.entries(bundle.scenes)) {
    const fileName = sceneRef.startsWith("scenes/")
      ? sceneRef.slice("scenes/".length)
      : sceneRef;
    const safePath = resolveSafeChildPath(scenesDir, fileName);
    fs.mkdirSync(path.dirname(safePath), { recursive: true });
    fs.writeFileSync(safePath, serializeDeterministicJson(scene), "utf8");
    writtenSceneFiles.add(path.basename(safePath));
  }

  // Clean up deleted scene JSONs so projects/<id>/ stays strictly tidy
  for (const existing of fs.readdirSync(scenesDir)) {
    if (existing.endsWith(".json") && !writtenSceneFiles.has(existing)) {
      fs.unlinkSync(path.join(scenesDir, existing));
    }
  }

  const localesDir = path.join(projectDir, "locales");
  const localeEntries = Object.entries(bundle.locales ?? {});
  if (localeEntries.length > 0) {
    fs.mkdirSync(localesDir, { recursive: true });
    const writtenLocaleFiles = new Set<string>();
    for (const [locale, table] of localeEntries) {
      if (!isValidLocaleCode(locale)) {
        throw new Error(`Invalid locale code '${locale}'.`);
      }
      const fileName = `${locale}.json`;
      const safePath = resolveSafeChildPath(localesDir, fileName);
      const sortedTable: LocaleTable = sortLocaleTable(table);
      fs.writeFileSync(safePath, serializeDeterministicJson(sortedTable), "utf8");
      writtenLocaleFiles.add(fileName);
    }
    for (const existing of fs.readdirSync(localesDir)) {
      if (existing.endsWith(".json") && !writtenLocaleFiles.has(existing)) {
        fs.unlinkSync(path.join(localesDir, existing));
      }
    }
  } else if (fs.existsSync(localesDir)) {
    for (const existing of fs.readdirSync(localesDir)) {
      if (existing.endsWith(".json")) {
        fs.unlinkSync(path.join(localesDir, existing));
      }
    }
    if (fs.readdirSync(localesDir).length === 0) {
      fs.rmdirSync(localesDir);
    }
  }
}

export function saveAssetFileToProjectDir(
  projectDir: string,
  relativePath: string,
  bytes: Uint8Array
): string {
  const cleanRel = relativePath.replace(/^\/+/, "").replace(/\\/g, "/");
  if (!cleanRel.startsWith("assets/")) {
    throw new Error(`Asset path must stay inside assets/: '${relativePath}'`);
  }
  const dest = resolveSafeChildPath(projectDir, cleanRel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, bytes);
  return cleanRel;
}

export function createStarterBundle(id: string, title: string): StoryBundle {
  return migrateBundle({
    project: {
      schemaVersion: "0.2.0",
      id,
      title: title.trim() || id,
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: { backgrounds: {}, characters: {}, cutscenes: {}, audio: {} },
      variables: {}
    },
    graph: {
      schemaVersion: "0.2.0",
      startNodeId: "scene_01",
      chapters: [{ id: "ch_01", title: "1장: 프롤로그", summary: "이 챕터의 이야기를 요약해 보세요.", color: "#38bdf8", position: { x: 80, y: 140 } }],
      chapterEdges: [],
      nodes: [{
        id: "scene_01",
        type: "scene",
        title: "프롤로그",
        chapterId: "ch_01",
        sceneRef: "scenes/scene_01.json",
        nextNodeId: "__unlinked__",
        position: { x: 80, y: 140 }
      }]
    },
    scenes: {
      "scenes/scene_01.json": {
        schemaVersion: "0.2.0",
        id: "scene_01",
        beats: [{ type: "vn", speaker: null, text: "첫 장면의 대사를 입력하세요." }]
      }
    }
  });
}

export function createNewProjectInWorkspace(
  projectsRoot: string,
  rawId: string,
  title: string
): { id: string; dirPath: string; bundle: StoryBundle } {
  const id = assertSafeProjectId(sanitizeProjectId(rawId));
  const dirPath = resolveSafeChildPath(projectsRoot, id);
  if (fs.existsSync(dirPath)) {
    throw new Error(`Project '${id}' already exists in projects/.`);
  }
  const bundle = createStarterBundle(id, title);
  saveProjectToDir(dirPath, bundle);
  fs.mkdirSync(path.join(dirPath, "assets"), { recursive: true });
  return { id, dirPath, bundle };
}

/** Permanently deletes a project folder (nested git repo included). Cannot be undone. */
export function deleteProjectInWorkspace(
  projectsRoot: string,
  rawId: string
): { id: string; deletedPath: string } {
  const id = assertSafeProjectId(rawId);
  const dirPath = resolveSafeChildPath(projectsRoot, id);
  if (!fs.existsSync(path.join(dirPath, "project.json"))) {
    throw new Error(`Project '${id}' does not exist in projects/.`);
  }
  // retries ride out brief Windows locks (EBUSY/EPERM from watchers or indexers)
  fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  return { id, deletedPath: dirPath };
}
