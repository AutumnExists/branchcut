import type { ExportOptions, ExportResult, ExportTargetDescriptor } from "../types.js";

export const GODOT4_TARGET_DESCRIPTOR: ExportTargetDescriptor = {
  id: "godot4",
  name: "Godot 4 Project (PC · Mobile · Console)",
  stage: "Stage 2",
  available: false,
  summary:
    "Godot 4 범용 GDScript 런타임 + 자동 생성된 project.godot/export_presets.cfg + 필수 에셋만 조립합니다. (Stage 2 구현 예정)",
  platforms: ["Windows", "macOS", "Linux", "iOS", "Android", "Console (via W4)"],
  outputDescription:
    "project.godot · export_presets.cfg · runtime/*.gd · fonts/ · story/ (필수 에셋만)"
};

export function exportGodot4Target(_options: ExportOptions): ExportResult {
  throw new Error(
    "Godot 4 export target is scheduled for Stage 2 (see docs/architecture-export-and-projects.md)."
  );
}
