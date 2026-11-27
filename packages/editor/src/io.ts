import {
  migrateBundle,
  serializeDeterministicJson,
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
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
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
  map: Record<string, string>
): Promise<void> {
  for await (const entry of dir.values()) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.kind === "file") {
      const file = await (entry as FileHandleLike).getFile();
      map[rel] = URL.createObjectURL(file);
    } else if (entry.kind === "directory") {
      await readAllAssets(entry as unknown as DirectoryHandleLike, rel, map);
    }
  }
}

export async function openProjectFolder(): Promise<{
  bundle: StoryBundle;
  assetUrlMap: Record<string, string>;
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

  const assetUrlMap: Record<string, string> = {};
  try {
    const assetsDir = await dirHandle.getDirectoryHandle("assets");
    await readAllAssets(assetsDir, "assets", assetUrlMap);
  } catch {
    // optional assets dir
  }

  return {
    bundle: migrateBundle({ project, graph, scenes }),
    assetUrlMap,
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
