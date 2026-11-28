import type { RequiredAssetsReport, ValidationResult } from "@branchcut/core";

export type ExportTargetId = "web" | "godot4";

export interface ExportTargetDescriptor {
  id: ExportTargetId;
  name: string;
  stage: "Stage 1" | "Stage 2";
  available: boolean;
  summary: string;
  platforms: string[];
  outputDescription: string;
}

export interface WorkspaceProjectSummary {
  id: string;
  title: string;
  dirPath: string;
  nodeCount: number;
  sceneCount: number;
  endingCount: number;
  gameOverCount: number;
  assetFileCount: number;
  updatedAt: string;
}

export interface ExportOptions {
  target: ExportTargetId;
  projectDir: string;
  outputDir: string;
  /** When true, also writes `<projectId>-<target>.zip` alongside outputDir (or zipPath). */
  createZip?: boolean;
  zipPath?: string;
  /** Override prebuilt web-runtime directory (defaults to @branchcut/exporter/dist/web-runtime). */
  runtimeDir?: string;
  /** Allow exporting even if validator reports errors (default: false). */
  allowErrors?: boolean;
}

export interface ExportResult {
  target: ExportTargetId;
  projectId: string;
  projectTitle: string;
  outputDir: string;
  zipPath?: string;
  validation: ValidationResult;
  assetReport: RequiredAssetsReport;
  copiedFiles: string[];
  missingAssetFiles: string[];
  totalBytes: number;
  durationMs: number;
}
