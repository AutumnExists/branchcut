import { migrateBundle, type StoryBundle } from "@branchcut/core";
import demoProject from "../../../samples/demo-escape/project.json";
import demoGraph from "../../../samples/demo-escape/graph.json";

const sceneModules = import.meta.glob("../../../samples/demo-escape/scenes/*.json", {
  eager: true,
  import: "default"
}) as Record<string, unknown>;

const assetModules = import.meta.glob("../../../samples/demo-escape/assets/**/*", {
  eager: true,
  query: "?url",
  import: "default"
}) as Record<string, string>;

export interface LoadedWorkspace {
  bundle: StoryBundle;
  assetUrlMap: Record<string, string>;
  sourceLabel: string;
}

export function loadBuiltInDemo(): LoadedWorkspace {
  const scenes: Record<string, unknown> = {};
  for (const [fullPath, mod] of Object.entries(sceneModules)) {
    const idx = fullPath.lastIndexOf("/scenes/");
    if (idx !== -1) {
      const rel = fullPath.slice(idx + 1); // "scenes/foo.json"
      scenes[rel] = mod;
    }
  }

  const assetUrlMap: Record<string, string> = {};
  for (const [fullPath, url] of Object.entries(assetModules)) {
    const idx = fullPath.lastIndexOf("/assets/");
    if (idx !== -1) {
      const rel = fullPath.slice(idx + 1); // "assets/bg/foo.svg"
      assetUrlMap[rel] = url;
    }
  }

  const bundle = migrateBundle({
    project: demoProject,
    graph: demoGraph,
    scenes
  });

  return {
    bundle,
    assetUrlMap,
    sourceLabel: "samples/demo-escape (내장 샘플)"
  };
}
