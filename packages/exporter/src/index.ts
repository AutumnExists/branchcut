import { pruneBundleForExport, validateBundle } from "@branchcut/core";
import { loadProjectFromDir } from "./projects.js";
import { exportGodot4Target, GODOT4_TARGET_DESCRIPTOR } from "./targets/godot4.js";
import { exportWebTarget, WEB_TARGET_DESCRIPTOR } from "./targets/web.js";
import type { ExportOptions, ExportResult, ExportTargetDescriptor } from "./types.js";

export * from "./types.js";
export * from "./projects.js";
export {
  WEB_TARGET_DESCRIPTOR,
  buildStandaloneIndexHtml,
  buildStoryDataScript,
  exportWebTarget
} from "./targets/web.js";
export { GODOT4_TARGET_DESCRIPTOR, exportGodot4Target } from "./targets/godot4.js";

export function listExportTargets(): ExportTargetDescriptor[] {
  return [WEB_TARGET_DESCRIPTOR, GODOT4_TARGET_DESCRIPTOR];
}

export function analyzeProjectExport(projectDir: string) {
  const { bundle } = loadProjectFromDir(projectDir);
  const validation = validateBundle(bundle);
  const { report: assetReport } = pruneBundleForExport(bundle);
  return {
    projectId: bundle.project.id,
    projectTitle: bundle.project.title,
    validation,
    assetReport
  };
}

export function exportProject(options: ExportOptions): ExportResult {
  if (options.target === "web") {
    return exportWebTarget(options);
  }
  if (options.target === "godot4") {
    return exportGodot4Target(options);
  }
  throw new Error(`Unknown export target: '${String(options.target)}'`);
}
