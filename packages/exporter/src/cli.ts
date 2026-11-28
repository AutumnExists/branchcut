#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  exportProject,
  listExportTargets,
  listWorkspaceProjects,
  type ExportTargetId
} from "./index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../../..");

function printUsage(): void {
  console.log(`BranchCut Universal Exporter CLI

Usage:
  npm run export -- <project-id> [--target web|godot4] [--out <dir>] [--zip] [--allow-errors]
  npm run export -- --list

Examples:
  npm run export -- --list
  npm run export -- toegeun-bulga --zip
  npm run export -- toegeun-bulga --target web --out ./exports/toegeun-bulga/web --zip
`);
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    printUsage();
    return;
  }

  const projectsRoot = path.join(REPO_ROOT, "projects");

  if (args.includes("--list")) {
    const projects = listWorkspaceProjects(projectsRoot);
    console.log(`Workspace projects (${projectsRoot}):`);
    if (projects.length === 0) {
      console.log("  (no projects found)");
    } else {
      for (const p of projects) {
        console.log(
          `  - ${p.id}: ${p.title} (${p.nodeCount} nodes, ${p.endingCount} endings, ${p.assetFileCount} asset files)`
        );
      }
    }
    console.log("\nAvailable export targets:");
    for (const t of listExportTargets()) {
      console.log(`  - ${t.id} [${t.stage}] (${t.available ? "ready" : "planned"}): ${t.name}`);
    }
    return;
  }

  let projectId: string | null = null;
  let target: ExportTargetId = "web";
  let outDir: string | null = null;
  let createZip = false;
  let allowErrors = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--target" && args[i + 1]) {
      target = args[++i] as ExportTargetId;
    } else if (arg === "--out" && args[i + 1]) {
      outDir = args[++i]!;
    } else if (arg === "--zip") {
      createZip = true;
    } else if (arg === "--allow-errors") {
      allowErrors = true;
    } else if (!arg.startsWith("-") && !projectId) {
      projectId = arg;
    }
  }

  if (!projectId) {
    console.error("Error: missing <project-id>.");
    printUsage();
    process.exit(1);
  }

  const projectDir = path.join(projectsRoot, projectId);
  const resolvedOutDir = outDir
    ? path.resolve(outDir)
    : path.join(REPO_ROOT, "exports", projectId, target);

  const result = exportProject({
    target,
    projectDir,
    outputDir: resolvedOutDir,
    createZip,
    allowErrors
  });

  console.log(`\n[BranchCut Export Complete]`);
  console.log(`  Project : ${result.projectTitle} (${result.projectId})`);
  console.log(`  Target  : ${result.target}`);
  console.log(`  Output  : ${result.outputDir}`);
  if (result.zipPath) {
    console.log(`  Archive : ${result.zipPath}`);
  }
  console.log(
    `  Files   : ${result.copiedFiles.length} total (4 runtime/data + ${
      result.copiedFiles.length - 4
    } referenced assets)`
  );
  console.log(
    `  Pruned  : ${result.assetReport.unusedAssetFiles.length} unused asset(s), ${result.assetReport.orphanSceneRefs.length} orphan scene(s)`
  );
  if (result.missingAssetFiles.length > 0) {
    console.warn(`  Missing : ${result.missingAssetFiles.join(", ")}`);
  }
  console.log(
    `  Size    : ${(result.totalBytes / 1024).toFixed(1)} KB (${result.durationMs} ms)`
  );
}

main();
