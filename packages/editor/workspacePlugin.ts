import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { migrateBundle } from "@branchcut/core";
import {
  assertSafeProjectId,
  createNewProjectInWorkspace,
  exportProject,
  listExportTargets,
  listWorkspaceProjects,
  loadProjectFromDir,
  resolveSafeChildPath,
  saveAssetFileToProjectDir,
  saveProjectToDir,
  type ExportTargetId
} from "@branchcut/exporter";

function guessMime(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".webm")) return "audio/webm";
  if (lower.endsWith(".zip")) return "application/zip";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  return "application/octet-stream";
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

export function branchcutWorkspacePlugin(repoRoot: string): Plugin {
  const projectsRoot = path.join(repoRoot, "projects");
  const exportsRoot = path.join(repoRoot, "exports");

  const createHandler = () => {
    return async (
      req: IncomingMessage,
      res: ServerResponse,
      next: (err?: unknown) => void
    ) => {
      const rawUrl = req.url ?? "";
      if (!rawUrl.startsWith("/__branchcut/")) {
        next();
        return;
      }

      const urlObj = new URL(rawUrl, "http://127.0.0.1");
      const pathname = decodeURIComponent(urlObj.pathname);
      const method = (req.method ?? "GET").toUpperCase();

      try {
        // 1. GET /__branchcut/projects -> list projects + export targets
        if (method === "GET" && pathname === "/__branchcut/projects") {
          fs.mkdirSync(projectsRoot, { recursive: true });
          const projects = listWorkspaceProjects(projectsRoot);
          sendJson(res, 200, {
            available: true,
            projectsRoot,
            exportsRoot,
            projects,
            targets: listExportTargets()
          });
          return;
        }

        // 2. POST /__branchcut/projects -> create new independent project folder
        if (method === "POST" && pathname === "/__branchcut/projects") {
          const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
            id?: string;
            title?: string;
          };
          const created = createNewProjectInWorkspace(
            projectsRoot,
            body.id ?? body.title ?? "new-game",
            body.title ?? body.id ?? "새 게임"
          );
          sendJson(res, 201, {
            id: created.id,
            bundle: created.bundle,
            projects: listWorkspaceProjects(projectsRoot)
          });
          return;
        }

        // 3. GET /__branchcut/exports/:id/:filename -> download release ZIP
        const exportDownloadMatch = pathname.match(
          /^\/__branchcut\/exports\/([^/]+)\/([^/]+)$/
        );
        if (method === "GET" && exportDownloadMatch) {
          const projectId = assertSafeProjectId(exportDownloadMatch[1]!);
          const fileName = exportDownloadMatch[2]!;
          const targetFile = resolveSafeChildPath(
            path.join(exportsRoot, projectId),
            fileName
          );
          if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
            sendJson(res, 404, { error: "Export file not found." });
            return;
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", guessMime(targetFile));
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="${path.basename(targetFile)}"`
          );
          res.end(fs.readFileSync(targetFile));
          return;
        }

        // 4. POST /__branchcut/projects/:id/export -> run clean exporter
        const exportMatch = pathname.match(/^\/__branchcut\/projects\/([^/]+)\/export$/);
        if (method === "POST" && exportMatch) {
          const projectId = assertSafeProjectId(exportMatch[1]!);
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);
          const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
            target?: ExportTargetId;
            createZip?: boolean;
            bundle?: unknown;
          };

          // Flush latest editor state before exporting so release matches editor 100%
          if (body.bundle) {
            saveProjectToDir(projectDir, migrateBundle(body.bundle));
          }

          const target: ExportTargetId = body.target ?? "web";
          const outputDir = path.join(exportsRoot, projectId, target);
          const result = exportProject({
            target,
            projectDir,
            outputDir,
            createZip: body.createZip ?? true
          });

          const zipDownloadUrl = result.zipPath
            ? `/__branchcut/exports/${encodeURIComponent(projectId)}/${encodeURIComponent(
                path.basename(result.zipPath)
              )}`
            : undefined;

          sendJson(res, 200, {
            target: result.target,
            projectId: result.projectId,
            projectTitle: result.projectTitle,
            outputDir: result.outputDir,
            zipPath: result.zipPath,
            zipDownloadUrl,
            copiedFiles: result.copiedFiles,
            missingAssetFiles: result.missingAssetFiles,
            totalBytes: result.totalBytes,
            durationMs: result.durationMs,
            stats: {
              totalRegisteredFiles: result.assetReport.totalRegisteredFiles,
              requiredFilesCount: result.assetReport.requiredAssetFiles.length,
              unusedFilesCount: result.assetReport.unusedAssetFiles.length,
              unusedAssetFiles: result.assetReport.unusedAssetFiles,
              orphanSceneRefs: result.assetReport.orphanSceneRefs
            }
          });
          return;
        }

        // 5. GET/PUT /__branchcut/projects/:id/assets/* -> serve or upload asset
        const assetMatch = pathname.match(
          /^\/__branchcut\/projects\/([^/]+)\/(assets\/.+)$/
        );
        if (assetMatch) {
          const projectId = assertSafeProjectId(assetMatch[1]!);
          const relAsset = assetMatch[2]!;
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);

          if (method === "GET") {
            const fullPath = resolveSafeChildPath(projectDir, relAsset);
            if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
              res.statusCode = 404;
              res.end("Asset not found");
              return;
            }
            res.statusCode = 200;
            res.setHeader("Content-Type", guessMime(fullPath));
            res.setHeader("Cache-Control", "no-cache");
            res.end(fs.readFileSync(fullPath));
            return;
          }

          if (method === "PUT") {
            const raw = await readRawBody(req);
            const savedRel = saveAssetFileToProjectDir(
              projectDir,
              relAsset,
              new Uint8Array(raw)
            );
            sendJson(res, 200, {
              ok: true,
              relativePath: savedRel,
              size: raw.byteLength,
              url: `/__branchcut/projects/${encodeURIComponent(projectId)}/${savedRel}`
            });
            return;
          }
        }

        // 6. GET/PUT /__branchcut/projects/:id -> load or save project bundle
        const projectMatch = pathname.match(/^\/__branchcut\/projects\/([^/]+)$/);
        if (projectMatch) {
          const projectId = assertSafeProjectId(projectMatch[1]!);
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);

          if (method === "GET") {
            const loaded = loadProjectFromDir(projectDir);
            sendJson(res, 200, {
              id: projectId,
              bundle: loaded.bundle,
              assetSizes: loaded.assetSizes
            });
            return;
          }

          if (method === "PUT") {
            const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
              bundle: unknown;
            };
            const migrated = migrateBundle(body.bundle);
            saveProjectToDir(projectDir, migrated);
            sendJson(res, 200, {
              ok: true,
              id: projectId,
              projects: listWorkspaceProjects(projectsRoot)
            });
            return;
          }
        }

        sendJson(res, 404, { error: `Unknown BranchCut workspace API route: ${pathname}` });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : String(err)
        });
      }
    };
  };

  return {
    name: "branchcut-workspace-api",
    configureServer(server) {
      server.middlewares.use(createHandler());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createHandler());
    }
  };
}
