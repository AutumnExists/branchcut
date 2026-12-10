import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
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
  deleteProjectInWorkspace,
  type ExportTargetId,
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

function writeAtomicText(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temp, content, "utf8");
    fs.renameSync(temp, file);
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

export function branchcutWorkspacePlugin(repoRoot: string): Plugin {
  const projectsRoot = path.join(repoRoot, "projects");
  const exportsRoot = path.join(repoRoot, "exports");

  const createHandler = () => {
    return async (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => {
      const rawUrl = req.url ?? "";
      if (!rawUrl.startsWith("/__branchcut/")) {
        next();
        return;
      }

      const urlObj = new URL(rawUrl, "http://127.0.0.1");
      const pathname = decodeURIComponent(urlObj.pathname);
      const method = (req.method ?? "GET").toUpperCase();

      try {
        const copyMatch = pathname.match(/^\/__branchcut\/projects\/([^/]+)\/copy$/);
        if (copyMatch && method === "POST") {
          const sourceId = assertSafeProjectId(copyMatch[1]!);
          const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
            id?: string;
            title?: string;
          };
          const targetId = assertSafeProjectId(body.id ?? "");
          const sourceDir = resolveSafeChildPath(projectsRoot, sourceId),
            targetDir = resolveSafeChildPath(projectsRoot, targetId);
          if (!fs.existsSync(resolveSafeChildPath(sourceDir, "project.json"))) {
            sendJson(res, 404, { error: "원본 프로젝트 없음" });
            return;
          }
          if (fs.existsSync(targetDir)) {
            sendJson(res, 409, { error: "대상 프로젝트가 이미 존재합니다" });
            return;
          }
          fs.cpSync(sourceDir, targetDir, {
            recursive: true,
            errorOnExist: true,
            force: false,
          });
          const projectFile = resolveSafeChildPath(targetDir, "project.json"),
            project = JSON.parse(fs.readFileSync(projectFile, "utf8")) as {
              id: string;
              title: string;
            };
          project.id = targetId;
          if (body.title?.trim()) project.title = body.title.trim();
          fs.writeFileSync(projectFile, JSON.stringify(project, null, 2) + "\n");
          sendJson(res, 201, {
            id: targetId,
            projects: listWorkspaceProjects(projectsRoot),
          });
          return;
        }
        const manuscriptEditMatch = pathname.match(
          /^\/__branchcut\/projects\/([^/]+)\/planning\/manuscript$/,
        );
        if (manuscriptEditMatch) {
          const projectId = assertSafeProjectId(manuscriptEditMatch[1]!);
          const fileName = urlObj.searchParams.get("file") ?? "";
          if (!/^[^\\/]+\.md$/.test(fileName)) {
            sendJson(res, 400, { error: "대본 파일명 오류" });
            return;
          }
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);
          const file = resolveSafeChildPath(
            resolveSafeChildPath(projectDir, "manuscript"),
            fileName,
          );
          if (!fs.existsSync(file)) {
            sendJson(res, 404, { error: "대본 파일 없음" });
            return;
          }
          const text = fs.readFileSync(file, "utf8"),
            revision = crypto.createHash("sha256").update(text).digest("hex");
          if (method === "GET") {
            sendJson(res, 200, { content: text, revision });
            return;
          }
          if (method === "PUT") {
            const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
              content: string;
              revision: string;
            };
            if (body.revision !== revision) {
              sendJson(res, 409, {
                error: "대본 외부 변경 확인 필요",
                content: text,
                revision,
              });
              return;
            }
            if (typeof body.content !== "string" || body.content.length > 2_000_000) {
              sendJson(res, 400, { error: "대본 내용 오류" });
              return;
            }
            const temp = resolveSafeChildPath(
              path.dirname(file),
              `.${fileName}.${crypto.randomUUID()}.tmp`,
            );
            fs.writeFileSync(temp, body.content, "utf8");
            fs.renameSync(temp, file);
            sendJson(res, 200, {
              ok: true,
              revision: crypto.createHash("sha256").update(body.content).digest("hex"),
            });
            return;
          }
        }
        const skeletonMatch = pathname.match(
          /^\/__branchcut\/projects\/([^/]+)\/planning\/skeleton$/,
        );
        if (skeletonMatch && method === "POST") {
          const projectId = assertSafeProjectId(skeletonMatch[1]!);
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);
          const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
            file: string;
            content: string;
            cards: {
              cardId: string;
              sceneId: string;
              baselineOutline: string;
            }[];
          };
          if (
            !/^draft_[A-Za-z0-9_-]+\.md$/.test(body.file) ||
            typeof body.content !== "string" ||
            body.content.length > 1_000_000 ||
            !Array.isArray(body.cards)
          ) {
            sendJson(res, 400, { error: "뼈대 파일명 또는 내용 오류" });
            return;
          }
          const manuscriptDir = resolveSafeChildPath(projectDir, "manuscript");
          const planningDir = resolveSafeChildPath(projectDir, "planning");
          const target = resolveSafeChildPath(manuscriptDir, body.file);
          if (fs.existsSync(target)) {
            sendJson(res, 409, {
              error: "이미 대본 파일이 존재합니다. 기존 대본 연결 또는 새 파일명을 선택하세요.",
            });
            return;
          }
          fs.mkdirSync(manuscriptDir, { recursive: true });
          fs.mkdirSync(planningDir, { recursive: true });
          const linksFile = resolveSafeChildPath(planningDir, "links.json");
          const links = fs.existsSync(linksFile)
            ? (JSON.parse(fs.readFileSync(linksFile, "utf8")) as {
                cardId: string;
                sceneId: string;
                file: string;
              }[])
            : [];
          if (body.cards.some((card) => links.some((link) => link.cardId === card.cardId))) {
            sendJson(res, 409, {
              error: "이미 연결된 사건입니다. 기존 연결을 검토하세요.",
            });
            return;
          }
          fs.writeFileSync(target, body.content, {
            encoding: "utf8",
            flag: "wx",
          });
          const snapshot = {
            createdAt: new Date().toISOString(),
            file: body.file,
            cards: body.cards,
          };
          const baselineDir = resolveSafeChildPath(planningDir, "baselines");
          fs.mkdirSync(baselineDir, { recursive: true });
          fs.writeFileSync(
            resolveSafeChildPath(
              baselineDir,
              `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.json`,
            ),
            JSON.stringify(snapshot, null, 2),
            { flag: "wx" },
          );
          const nextLinks = [
            ...links,
            ...body.cards.map((card) => {
              const marker = `### 🎬 scene: ${card.sceneId}`;
              const start = body.content.indexOf(marker);
              const next = start < 0 ? -1 : body.content.indexOf("\n### ", start + marker.length);
              const section =
                start < 0
                  ? body.content
                  : body.content.slice(start, next < 0 ? undefined : next + 1);
              return {
                ...card,
                file: body.file,
                baselineScene: crypto.createHash("sha256").update(section).digest("hex"),
                reviewed: false,
              };
            }),
          ];
          fs.writeFileSync(linksFile, JSON.stringify(nextLinks, null, 2));
          sendJson(res, 201, { ok: true, file: body.file, links: nextLinks });
          return;
        }
        const planningMatch = pathname.match(/^\/__branchcut\/projects\/([^/]+)\/planning$/);
        if (planningMatch) {
          const projectId = assertSafeProjectId(planningMatch[1]!);
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);
          const planningDir = resolveSafeChildPath(projectDir, "planning");
          const outlineFile = resolveSafeChildPath(planningDir, "outline.md");
          const layoutFile = resolveSafeChildPath(planningDir, "layout.json");
          const linksFile = resolveSafeChildPath(planningDir, "links.json");
          const reviewsFile = resolveSafeChildPath(planningDir, "reviews.json");
          const recoveryFile = resolveSafeChildPath(planningDir, "recovery/last-good-outline.md");
          const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
          const readCurrent = () => {
            const outline = fs.existsSync(outlineFile)
              ? fs.readFileSync(outlineFile, "utf8")
              : "---\noutlineVersion: 1\ntitle: 새 이야기\nstart: ?\n---\n\n## 1막 {#act_1}\n### 시작 {#seq_start}\n";
            const layout = fs.existsSync(layoutFile)
              ? JSON.parse(fs.readFileSync(layoutFile, "utf8"))
              : {};
            const links = fs.existsSync(linksFile)
              ? JSON.parse(fs.readFileSync(linksFile, "utf8"))
              : [];
            const reviews = fs.existsSync(reviewsFile)
              ? JSON.parse(fs.readFileSync(reviewsFile, "utf8"))
              : [];
            const lastGoodOutline = fs.existsSync(recoveryFile)
              ? fs.readFileSync(recoveryFile, "utf8")
              : outline;
            const backupFile = resolveSafeChildPath(planningDir, "recovery/before-save.json");
            const recoveryBackup = fs.existsSync(backupFile)
              ? JSON.parse(fs.readFileSync(backupFile, "utf8"))
              : undefined;
            return {
              outline,
              layout,
              links,
              reviews,
              lastGoodOutline,
              recoveryBackup,
              revision: hash(JSON.stringify([outline, layout, links, reviews])),
            };
          };
          if (method === "GET") {
            const current = readCurrent();
            const manuscriptDir = resolveSafeChildPath(projectDir, "manuscript");
            const scenes: {
              file: string;
              id: string;
              title: string;
              excerpt: string;
              hash: string;
              candidate?: boolean;
            }[] = [];
            if (fs.existsSync(manuscriptDir))
              for (const file of fs
                .readdirSync(manuscriptDir)
                .filter((name) => name.endsWith(".md"))) {
                const body = fs.readFileSync(resolveSafeChildPath(manuscriptDir, file), "utf8");
                const sections = [
                  ...body.matchAll(
                    /^###\s+[^\n]*?\b(?:scene|branch|ending|game_over):\s*([\w-]+)[^\n]*$/gm,
                  ),
                ];
                for (let i = 0; i < sections.length; i++) {
                  const start = sections[i]!.index!,
                    end = sections[i + 1]?.index ?? body.length;
                  const content = body.slice(start, end);
                  scenes.push({
                    file,
                    id: sections[i]![1]!,
                    title: sections[i]![0],
                    excerpt: content.slice(0, 350),
                    hash: hash(content),
                  });
                }
                const headings = [...body.matchAll(/^###\s+(.+)$/gm)];
                for (let i = 0; i < headings.length; i++) {
                  const title = headings[i]![0];
                  if (/\b(?:scene|branch|ending|game_over):\s*[\w-]+/.test(title)) continue;
                  const start = headings[i]!.index!,
                    end = headings[i + 1]?.index ?? body.length;
                  const content = body.slice(start, end),
                    marker = `${title}\n${content.split("\n").find((line) => line.trim() && line !== title) ?? ""}`;
                  scenes.push({
                    file,
                    id: `marker_${hash(marker).slice(0, 12)}`,
                    title,
                    excerpt: content.slice(0, 350),
                    hash: hash(content),
                    candidate: true,
                  });
                }
              }
            sendJson(res, 200, { ...current, scenes });
            return;
          }
          if (method === "PUT") {
            const body = JSON.parse((await readRawBody(req)).toString("utf8")) as {
              outline: string;
              revision: string;
              layout?: unknown;
              links?: unknown;
              reviews?: unknown;
              lastGoodOutline?: string;
            };
            const old = readCurrent();
            if (old.revision !== body.revision) {
              sendJson(res, 409, { error: "외부 변경 확인 필요", ...old });
              return;
            }
            fs.mkdirSync(planningDir, { recursive: true });
            const backupFile = resolveSafeChildPath(planningDir, "recovery/before-save.json");
            writeAtomicText(backupFile, JSON.stringify(old, null, 2));
            writeAtomicText(outlineFile, body.outline);
            if (body.layout !== undefined)
              writeAtomicText(layoutFile, JSON.stringify(body.layout, null, 2));
            if (body.links !== undefined) {
              if (JSON.stringify(body.links) !== JSON.stringify(old.links)) {
                const baselineDir = resolveSafeChildPath(planningDir, "baselines");
                fs.mkdirSync(baselineDir, { recursive: true });
                fs.writeFileSync(
                  resolveSafeChildPath(
                    baselineDir,
                    `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.json`,
                  ),
                  JSON.stringify(
                    { createdAt: new Date().toISOString(), links: body.links },
                    null,
                    2,
                  ),
                  { flag: "wx" },
                );
              }
              writeAtomicText(linksFile, JSON.stringify(body.links, null, 2));
            }
            if (body.reviews !== undefined)
              writeAtomicText(reviewsFile, JSON.stringify(body.reviews, null, 2));
            if (typeof body.lastGoodOutline === "string")
              writeAtomicText(recoveryFile, body.lastGoodOutline);
            sendJson(res, 200, { ok: true, revision: readCurrent().revision });
            return;
          }
        }
        // 1. GET /__branchcut/projects -> list projects + export targets
        if (method === "GET" && pathname === "/__branchcut/projects") {
          fs.mkdirSync(projectsRoot, { recursive: true });
          const projects = listWorkspaceProjects(projectsRoot);
          sendJson(res, 200, {
            available: true,
            projectsRoot,
            exportsRoot,
            projects,
            targets: listExportTargets(),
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
            body.title ?? body.id ?? "새 게임",
          );
          sendJson(res, 201, {
            id: created.id,
            bundle: created.bundle,
            projects: listWorkspaceProjects(projectsRoot),
          });
          return;
        }

        // 3. GET /__branchcut/exports/:id/:filename -> download release ZIP
        const exportDownloadMatch = pathname.match(/^\/__branchcut\/exports\/([^/]+)\/([^/]+)$/);
        if (method === "GET" && exportDownloadMatch) {
          const projectId = assertSafeProjectId(exportDownloadMatch[1]!);
          const fileName = exportDownloadMatch[2]!;
          const targetFile = resolveSafeChildPath(path.join(exportsRoot, projectId), fileName);
          if (!fs.existsSync(targetFile) || !fs.statSync(targetFile).isFile()) {
            sendJson(res, 404, { error: "Export file not found." });
            return;
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", guessMime(targetFile));
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="${path.basename(targetFile)}"`,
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
            createZip: body.createZip ?? true,
          });

          const zipDownloadUrl = result.zipPath
            ? `/__branchcut/exports/${encodeURIComponent(projectId)}/${encodeURIComponent(
                path.basename(result.zipPath),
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
              orphanSceneRefs: result.assetReport.orphanSceneRefs,
            },
          });
          return;
        }

        // 5. GET/PUT /__branchcut/projects/:id/assets/* -> serve or upload asset
        const assetMatch = pathname.match(/^\/__branchcut\/projects\/([^/]+)\/(assets\/.+)$/);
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
            const savedRel = saveAssetFileToProjectDir(projectDir, relAsset, new Uint8Array(raw));
            sendJson(res, 200, {
              ok: true,
              relativePath: savedRel,
              size: raw.byteLength,
              url: `/__branchcut/projects/${encodeURIComponent(projectId)}/${savedRel}`,
            });
            return;
          }
        }

        // 6. GET/PUT/DELETE /__branchcut/projects/:id -> load, save or delete a project
        const projectMatch = pathname.match(/^\/__branchcut\/projects\/([^/]+)$/);
        if (projectMatch) {
          const projectId = assertSafeProjectId(projectMatch[1]!);
          const projectDir = resolveSafeChildPath(projectsRoot, projectId);

          if (method === "GET") {
            const loaded = loadProjectFromDir(projectDir);
            sendJson(res, 200, {
              id: projectId,
              bundle: loaded.bundle,
              assetSizes: loaded.assetSizes,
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
              projects: listWorkspaceProjects(projectsRoot),
            });
            return;
          }

          if (method === "DELETE") {
            const deleted = deleteProjectInWorkspace(projectsRoot, projectId);
            sendJson(res, 200, {
              ok: true,
              deletedPath: deleted.deletedPath,
              projects: listWorkspaceProjects(projectsRoot),
            });
            return;
          }
        }

        sendJson(res, 404, {
          error: `Unknown BranchCut workspace API route: ${pathname}`,
        });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : String(err),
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
    },
  };
}
