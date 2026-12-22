import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import {
  getAudioAssetSources,
  getImageAssetPath,
  isValidLocaleCode,
  migrateBundle,
  serializeDeterministicJson,
  sortLocaleTable,
  type StoryBundle
} from "@branchcut/core";

export interface DirectoryHandleLike {
  name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<DirectoryHandleLike>;
  values(): AsyncIterableIterator<FileSystemHandleLike>;
}

interface FileSystemHandleLike {
  kind: "file" | "directory";
  name: string;
}

interface FileHandleLike extends FileSystemHandleLike {
  kind: "file";
  getFile(): Promise<File>;
  createWritable(): Promise<{
    write(data: string | Blob | ArrayBuffer | Uint8Array): Promise<void>;
    close(): Promise<void>;
  }>;
}

export function supportsLocalFolderIO(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker ===
      "function"
  );
}

async function readAllAssets(
  dir: DirectoryHandleLike,
  prefix: string,
  urlMap: Record<string, string>,
  blobMap: Record<string, Blob>,
  sizeMap: Record<string, number>
): Promise<void> {
  for await (const entry of dir.values()) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.kind === "file") {
      const file = await (entry as FileHandleLike).getFile();
      urlMap[rel] = URL.createObjectURL(file);
      blobMap[rel] = file;
      sizeMap[rel] = file.size;
    } else if (entry.kind === "directory") {
      await readAllAssets(
        entry as unknown as DirectoryHandleLike,
        rel,
        urlMap,
        blobMap,
        sizeMap
      );
    }
  }
}

export async function openProjectFolder(): Promise<{
  bundle: StoryBundle;
  assetUrlMap: Record<string, string>;
  assetBlobMap: Record<string, Blob>;
  assetSizeMap: Record<string, number>;
  dirHandle: DirectoryHandleLike;
}> {
  const picker = (
    window as unknown as { showDirectoryPicker: () => Promise<DirectoryHandleLike> }
  ).showDirectoryPicker;
  const dirHandle = await picker();

  const projectFile = await (await dirHandle.getFileHandle("project.json")).getFile();
  const graphFile = await (await dirHandle.getFileHandle("graph.json")).getFile();
  const project = JSON.parse(await projectFile.text());
  const graph = JSON.parse(await graphFile.text());

  const scenes: Record<string, unknown> = {};
  try {
    const scenesDir = await dirHandle.getDirectoryHandle("scenes");
    for await (const entry of scenesDir.values()) {
      if (entry.kind === "file" && entry.name.endsWith(".json")) {
        const f = await (entry as FileHandleLike).getFile();
        scenes[`scenes/${entry.name}`] = JSON.parse(await f.text());
      }
    }
  } catch {
    // scenes folder may be empty on brand new projects
  }

  const locales: Record<string, Record<string, string>> = {};
  try {
    const localesDir = await dirHandle.getDirectoryHandle("locales");
    for await (const entry of localesDir.values()) {
      if (entry.kind === "file" && entry.name.endsWith(".json")) {
        const code = entry.name.slice(0, -".json".length);
        if (!isValidLocaleCode(code)) continue;
        const f = await (entry as FileHandleLike).getFile();
        locales[code] = JSON.parse(await f.text()) as Record<string, string>;
      }
    }
  } catch {
    // optional locales dir
  }

  const assetUrlMap: Record<string, string> = {};
  const assetBlobMap: Record<string, Blob> = {};
  const assetSizeMap: Record<string, number> = {};
  try {
    const assetsDir = await dirHandle.getDirectoryHandle("assets");
    await readAllAssets(assetsDir, "assets", assetUrlMap, assetBlobMap, assetSizeMap);
  } catch {
    // optional assets dir
  }

  return {
    bundle: migrateBundle({
      project,
      graph,
      scenes,
      ...(Object.keys(locales).length > 0 ? { locales } : {})
    }),
    assetUrlMap,
    assetBlobMap,
    assetSizeMap,
    dirHandle
  };
}

async function writeTextFile(
  dir: DirectoryHandleLike,
  filename: string,
  content: string
): Promise<void> {
  const fh = await dir.getFileHandle(filename, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
}

/**
 * Copies an uploaded image/audio file into the local project folder at `relativePath`
 * (e.g. "assets/char/mina_panic.png"), automatically creating subdirectories.
 */
export async function writeAssetToProjectFolder(
  dirHandle: DirectoryHandleLike,
  relativePath: string,
  fileOrBlob: Blob
): Promise<void> {
  const parts = relativePath.replace(/^\/+/, "").split("/").filter(Boolean);
  const fileName = parts.pop();
  if (!fileName) return;

  let curDir = dirHandle;
  for (const segment of parts) {
    curDir = await curDir.getDirectoryHandle(segment, { create: true });
  }
  const fh = await curDir.getFileHandle(fileName, { create: true });
  const writable = await fh.createWritable();
  await writable.write(fileOrBlob);
  await writable.close();
}

export async function saveProjectFolder(
  dirHandle: DirectoryHandleLike,
  bundle: StoryBundle
): Promise<void> {
  await writeTextFile(
    dirHandle,
    "project.json",
    serializeDeterministicJson(bundle.project)
  );
  await writeTextFile(
    dirHandle,
    "graph.json",
    serializeDeterministicJson(bundle.graph)
  );

  const scenesDir = await dirHandle.getDirectoryHandle("scenes", { create: true });
  for (const [sceneRef, scene] of Object.entries(bundle.scenes)) {
    const name = sceneRef.startsWith("scenes/")
      ? sceneRef.slice("scenes/".length)
      : sceneRef;
    await writeTextFile(scenesDir, name, serializeDeterministicJson(scene));
  }

  if (bundle.locales && Object.keys(bundle.locales).length > 0) {
    const localesDir = await dirHandle.getDirectoryHandle("locales", { create: true });
    for (const [locale, table] of Object.entries(bundle.locales)) {
      if (!isValidLocaleCode(locale)) continue;
      await writeTextFile(
        localesDir,
        `${locale}.json`,
        serializeDeterministicJson(sortLocaleTable(table))
      );
    }
  }
}

export function exportPortableBundle(bundle: StoryBundle): void {
  const json = serializeDeterministicJson(bundle);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${bundle.project.id || "story"}.branchcut.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importPortableBundle(file: File): Promise<StoryBundle> {
  const text = await file.text();
  return migrateBundle(JSON.parse(text));
}

function collectReferencedAssetPaths(bundle: StoryBundle): string[] {
  const paths = new Set<string>();
  const { assets } = bundle.project;
  for (const entry of Object.values(assets.backgrounds)) {
    const p = getImageAssetPath(entry);
    if (p) paths.add(p);
  }
  for (const entry of Object.values(assets.cutscenes)) {
    const p = getImageAssetPath(entry);
    if (p) paths.add(p);
  }
  for (const ch of Object.values(assets.characters)) {
    for (const expr of Object.values(ch.expressions)) {
      const p = getImageAssetPath(expr);
      if (p) paths.add(p);
    }
  }
  for (const entry of Object.values(assets.audio)) {
    for (const src of getAudioAssetSources(entry)) {
      if (!src.startsWith("synth:")) paths.add(src);
    }
  }
  return [...paths];
}

/**
 * Exports the entire project (`project.json`, `graph.json`, `scenes/*.json`, and `assets/*`)
 * as a single standard `.zip` archive identical to the local folder layout.
 */
export async function exportZipPackage(
  bundle: StoryBundle,
  assetBlobMap: Record<string, Blob>,
  assetUrlMap: Record<string, string>
): Promise<void> {
  const files: Zippable = {
    "project.json": strToU8(serializeDeterministicJson(bundle.project)),
    "graph.json": strToU8(serializeDeterministicJson(bundle.graph))
  };

  for (const [sceneRef, scene] of Object.entries(bundle.scenes)) {
    const cleanRef = sceneRef.replace(/^\/+/, "");
    files[cleanRef] = strToU8(serializeDeterministicJson(scene));
  }

  if (bundle.locales && Object.keys(bundle.locales).length > 0) {
    for (const [locale, table] of Object.entries(bundle.locales)) {
      if (!isValidLocaleCode(locale)) continue;
      files[`locales/${locale}.json`] = strToU8(
        serializeDeterministicJson(sortLocaleTable(table))
      );
    }
  }

  const assetPaths = collectReferencedAssetPaths(bundle);
  for (const relPath of assetPaths) {
    const cleanPath = relPath.replace(/^\/+/, "");
    const blob = assetBlobMap[relPath];
    if (blob) {
      files[cleanPath] = new Uint8Array(await blob.arrayBuffer());
      continue;
    }
    const url = assetUrlMap[relPath];
    if (url) {
      try {
        const res = await fetch(url);
        if (res.ok) {
          files[cleanPath] = new Uint8Array(await res.arrayBuffer());
        }
      } catch {
        // Ignore unresolvable external URLs
      }
    }
  }

  const zipped = zipSync(files, { level: 6 });
  const zipBytes = new Uint8Array(zipped.byteLength);
  zipBytes.set(zipped);
  const archiveBlob = new Blob([zipBytes.buffer], { type: "application/zip" });
  const downloadUrl = URL.createObjectURL(archiveBlob);
  const a = document.createElement("a");
  a.href = downloadUrl;
  a.download = `${bundle.project.id || "story"}.branchcut.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}

function guessMimeType(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".webm")) return "audio/webm";
  return "application/octet-stream";
}

export async function importZipPackage(file: File): Promise<{
  bundle: StoryBundle;
  assetUrlMap: Record<string, string>;
  assetBlobMap: Record<string, Blob>;
  assetSizeMap: Record<string, number>;
}> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const extracted = unzipSync(buf);

  // Support archives that wrap contents inside a single top-level folder
  const keys = Object.keys(extracted).filter((k) => !k.endsWith("/"));
  const projectKey = keys.find(
    (k) => k === "project.json" || k.endsWith("/project.json")
  );
  if (!projectKey) {
    throw new Error("ZIP 내부에 project.json이 없습니다.");
  }
  const prefix = projectKey.slice(0, projectKey.length - "project.json".length);

  const projectBytes = extracted[projectKey]!;
  const graphBytes = extracted[`${prefix}graph.json`];
  if (!graphBytes) {
    throw new Error("ZIP 내부에 graph.json이 없습니다.");
  }

  const project = JSON.parse(strFromU8(projectBytes));
  const graph = JSON.parse(strFromU8(graphBytes));
  const scenes: Record<string, unknown> = {};
  const locales: Record<string, Record<string, string>> = {};
  const assetUrlMap: Record<string, string> = {};
  const assetBlobMap: Record<string, Blob> = {};
  const assetSizeMap: Record<string, number> = {};

  for (const fullKey of keys) {
    if (!fullKey.startsWith(prefix)) continue;
    const rel = fullKey.slice(prefix.length);
    const bytes = extracted[fullKey]!;
    if (rel.startsWith("scenes/") && rel.endsWith(".json")) {
      scenes[rel] = JSON.parse(strFromU8(bytes));
    } else if (rel.startsWith("locales/") && rel.endsWith(".json")) {
      const code = rel.slice("locales/".length, -".json".length);
      if (isValidLocaleCode(code)) {
        locales[code] = JSON.parse(strFromU8(bytes)) as Record<string, string>;
      }
    } else if (rel.startsWith("assets/")) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: guessMimeType(rel) });
      assetBlobMap[rel] = blob;
      assetUrlMap[rel] = URL.createObjectURL(blob);
      assetSizeMap[rel] = blob.size;
    }
  }

  return {
    bundle: migrateBundle({
      project,
      graph,
      scenes,
      ...(Object.keys(locales).length > 0 ? { locales } : {})
    }),
    assetUrlMap,
    assetBlobMap,
    assetSizeMap
  };
}
