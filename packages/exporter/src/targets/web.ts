import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zipSync, type Zippable } from "fflate";
import {
  getDefaultLocale,
  pruneBundleForExport,
  resolveLocalizedBundle,
  validateBundle
} from "@branchcut/core";
import { loadProjectFromDir, resolveSafeChildPath, walkFilesRelative } from "../projects.js";
import type { ExportOptions, ExportResult, ExportTargetDescriptor } from "../types.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const WEB_TARGET_DESCRIPTOR: ExportTargetDescriptor = {
  id: "web",
  name: "Web Standalone (Prototype / itch.io)",
  stage: "Stage 1",
  available: true,
  summary:
    "불필요한 개발 파일·에디터·미사용 에셋·중복 JSON을 모두 제거한 초경량 순수 웹 배포판(index.html + 단일 런타임 + 필수 에셋만).",
  platforms: ["Web Browser", "itch.io", "Local file:// Double-Click"],
  outputDescription: "index.html · runtime.js · runtime.css · story-data.js · assets/ (필수 에셋만)"
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function resolveDefaultRuntimeDir(): string {
  // When running from dist/targets/web.js -> ../web-runtime
  const fromDist = path.resolve(__dirname, "../web-runtime");
  if (fs.existsSync(path.join(fromDist, "runtime.js"))) {
    return fromDist;
  }
  // When running directly via tsx/vitest from src/targets/web.ts -> ../../dist/web-runtime
  const fromSrc = path.resolve(__dirname, "../../dist/web-runtime");
  if (fs.existsSync(path.join(fromSrc, "runtime.js"))) {
    return fromSrc;
  }
  throw new Error(
    `Prebuilt web runtime not found. Run 'npm run build:runtime --workspace=@branchcut/exporter' first.`
  );
}

export function buildStandaloneIndexHtml(title: string, locale = "ko-KR"): string {
  const htmlLang = locale.toLowerCase().startsWith("en") ? "en" : "ko";
  return `<!doctype html>
<html lang="${htmlLang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <link rel="stylesheet" href="./runtime.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="./story-data.js"></script>
    <script src="./runtime.js"></script>
  </body>
</html>
`;
}

/**
 * Safely embeds compact JSON into a classic `<script>` assignment, escaping
 * `</script>` sequences and Unicode line separators.
 */
export function buildStoryDataScript(bundle: unknown): string {
  const json = JSON.stringify(bundle)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  return `window.__BRANCHCUT_BUNDLE__=${json};\n`;
}

export function exportWebTarget(options: ExportOptions): ExportResult {
  const startedAt = Date.now();
  const { bundle } = loadProjectFromDir(options.projectDir);
  const validation = validateBundle(bundle);

  if (!validation.valid && !options.allowErrors) {
    const firstErr = validation.errors[0]?.message ?? "Validation failed";
    throw new Error(
      `Export blocked: ${validation.errors.length} validation error(s). First error: ${firstErr}`
    );
  }

  const runtimeDir = options.runtimeDir ?? resolveDefaultRuntimeDir();
  const runtimeJsSrc = path.join(runtimeDir, "runtime.js");
  const runtimeCssSrc = path.join(runtimeDir, "runtime.css");
  if (!fs.existsSync(runtimeJsSrc) || !fs.existsSync(runtimeCssSrc)) {
    throw new Error(`Missing prebuilt runtime artifacts in '${runtimeDir}'.`);
  }

  const { bundle: prunedBundle, report: assetReport } = pruneBundleForExport(bundle);

  // Recreate clean output directory so stale files from older exports never linger
  const outputDir = path.resolve(options.outputDir);
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const copiedFiles: string[] = [];
  const missingAssetFiles: string[] = [];
  let totalBytes = 0;

  const writeOut = (relPath: string, content: string | Uint8Array) => {
    const dest = resolveSafeChildPath(outputDir, relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content);
    const size =
      typeof content === "string"
        ? Buffer.byteLength(content, "utf8")
        : content.byteLength;
    totalBytes += size;
    copiedFiles.push(relPath);
  };

  // 1. Minimal standalone shell (zero editor, zero raw JSON folder)
  const defaultLocale = getDefaultLocale(prunedBundle);
  const defaultLocalized = resolveLocalizedBundle(prunedBundle, defaultLocale);
  writeOut("index.html", buildStandaloneIndexHtml(defaultLocalized.project.title, defaultLocale));
  writeOut("runtime.js", fs.readFileSync(runtimeJsSrc));
  writeOut("runtime.css", fs.readFileSync(runtimeCssSrc));
  writeOut("story-data.js", buildStoryDataScript(prunedBundle));

  // 2. Copy ONLY referenced media assets (tree-shaken)
  for (const relPath of assetReport.requiredAssetFiles) {
    const srcFile = resolveSafeChildPath(options.projectDir, relPath);
    if (!fs.existsSync(srcFile)) {
      missingAssetFiles.push(relPath);
      continue;
    }
    const bytes = fs.readFileSync(srcFile);
    writeOut(relPath, bytes);
  }

  // 3. Optional clean release ZIP archive
  let zipPath: string | undefined;
  if (options.createZip) {
    const zipEntries: Zippable = {};
    for (const rel of walkFilesRelative(outputDir)) {
      zipEntries[rel] = fs.readFileSync(resolveSafeChildPath(outputDir, rel));
    }
    const zipped = zipSync(zipEntries, { level: 6 });
    zipPath = options.zipPath
      ? path.resolve(options.zipPath)
      : path.resolve(outputDir, "..", `${prunedBundle.project.id}-web.zip`);
    fs.mkdirSync(path.dirname(zipPath), { recursive: true });
    fs.writeFileSync(zipPath, zipped);
  }

  return {
    target: "web",
    projectId: prunedBundle.project.id,
    projectTitle: prunedBundle.project.title,
    outputDir,
    zipPath,
    validation,
    assetReport,
    copiedFiles: copiedFiles.sort(),
    missingAssetFiles,
    totalBytes,
    durationMs: Date.now() - startedAt
  };
}
