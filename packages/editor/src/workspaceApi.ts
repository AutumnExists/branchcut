import { migrateBundle, type StoryBundle } from "@branchcut/core";

export interface WorkspaceProjectItem {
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

export interface ExportTargetInfo {
  id: "web" | "godot4";
  name: string;
  stage: "Stage 1" | "Stage 2";
  available: boolean;
  summary: string;
  platforms: string[];
  outputDescription: string;
}

export interface WorkspaceInfoResponse {
  available: boolean;
  projectsRoot?: string;
  exportsRoot?: string;
  projects: WorkspaceProjectItem[];
  targets: ExportTargetInfo[];
}

export interface WorkspaceExportResponse {
  target: "web" | "godot4";
  projectId: string;
  projectTitle: string;
  outputDir: string;
  zipPath?: string;
  zipDownloadUrl?: string;
  copiedFiles: string[];
  missingAssetFiles: string[];
  totalBytes: number;
  durationMs: number;
  stats: {
    totalRegisteredFiles: number;
    requiredFilesCount: number;
    unusedFilesCount: number;
    unusedAssetFiles: string[];
    orphanSceneRefs: string[];
  };
}

const FALLBACK_TARGETS: ExportTargetInfo[] = [
  {
    id: "web",
    name: "Web Standalone (Prototype / itch.io)",
    stage: "Stage 1",
    available: true,
    summary:
      "불필요한 개발 파일·에디터·미사용 에셋·중복 JSON을 제거한 순수 웹 배포판(index.html + 단일 런타임 + 필수 에셋만).",
    platforms: ["Web Browser", "itch.io", "Local file:// Double-Click"],
    outputDescription: "index.html · runtime.js · runtime.css · story-data.js · assets/"
  },
  {
    id: "godot4",
    name: "Godot 4 Project (PC · Mobile · Console)",
    stage: "Stage 2",
    available: false,
    summary:
      "Godot 4 범용 GDScript 런타임 + project.godot/export_presets.cfg + 필수 에셋만 조립합니다. (Stage 2 예정)",
    platforms: ["Windows", "macOS", "Linux", "iOS", "Android", "Console (via W4)"],
    outputDescription:
      "project.godot · export_presets.cfg · runtime/*.gd · fonts/ · story/"
  }
];

export function workspaceAssetUrl(projectId: string, relativePath: string): string {
  const clean = relativePath.replace(/^\/+/, "");
  return `/__branchcut/projects/${encodeURIComponent(projectId)}/${clean}`;
}

export async function fetchWorkspaceInfo(): Promise<WorkspaceInfoResponse> {
  try {
    const res = await fetch("/__branchcut/projects", { cache: "no-store" });
    if (!res.ok) {
      return { available: false, projects: [], targets: FALLBACK_TARGETS };
    }
    return (await res.json()) as WorkspaceInfoResponse;
  } catch {
    return { available: false, projects: [], targets: FALLBACK_TARGETS };
  }
}

export async function loadWorkspaceProject(projectId: string): Promise<{
  id: string;
  bundle: StoryBundle;
  assetUrlMap: Record<string, string>;
  assetSizeMap: Record<string, number>;
}> {
  const res = await fetch(`/__branchcut/projects/${encodeURIComponent(projectId)}`, {
    cache: "no-store"
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `프로젝트 로드 실패 (${res.status})`);
  }
  const data = (await res.json()) as {
    id: string;
    bundle: unknown;
    assetSizes: Record<string, number>;
  };
  const assetUrlMap: Record<string, string> = {};
  for (const rel of Object.keys(data.assetSizes)) {
    assetUrlMap[rel] = workspaceAssetUrl(projectId, rel);
  }
  return {
    id: data.id,
    bundle: migrateBundle(data.bundle),
    assetUrlMap,
    assetSizeMap: data.assetSizes
  };
}

export async function createWorkspaceProject(
  id: string,
  title: string
): Promise<{
  id: string;
  bundle: StoryBundle;
  projects: WorkspaceProjectItem[];
}> {
  const res = await fetch("/__branchcut/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, title })
  });
  const data = (await res.json()) as {
    id?: string;
    bundle?: unknown;
    projects?: WorkspaceProjectItem[];
    error?: string;
  };
  if (!res.ok || !data.id || !data.bundle) {
    throw new Error(data.error ?? "프로젝트 생성 실패");
  }
  return {
    id: data.id,
    bundle: migrateBundle(data.bundle),
    projects: data.projects ?? []
  };
}

export async function copyWorkspaceProject(sourceId: string, id: string, title?: string): Promise<string> {
  const res = await fetch(`/__branchcut/projects/${encodeURIComponent(sourceId)}/copy`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, title }) });
  const data = await res.json() as { id?: string; error?: string };
  if (!res.ok || !data.id) throw new Error(data.error ?? "프로젝트 복사 실패");
  return data.id;
}

/** Moves the project folder to `projects/.trash/` (recoverable). */
export async function deleteWorkspaceProject(
  projectId: string
): Promise<{ trashedTo: string; projects: WorkspaceProjectItem[] }> {
  const res = await fetch(`/__branchcut/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE"
  });
  const data = (await res.json()) as {
    trashedTo?: string;
    projects?: WorkspaceProjectItem[];
    error?: string;
  };
  if (!res.ok || !data.trashedTo) throw new Error(data.error ?? `프로젝트 삭제 실패 (${res.status})`);
  return { trashedTo: data.trashedTo, projects: data.projects ?? [] };
}

export async function saveWorkspaceProject(
  projectId: string,
  bundle: StoryBundle
): Promise<WorkspaceProjectItem[]> {
  const res = await fetch(`/__branchcut/projects/${encodeURIComponent(projectId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bundle })
  });
  const data = (await res.json()) as {
    ok?: boolean;
    projects?: WorkspaceProjectItem[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error ?? "프로젝트 저장 실패");
  }
  return data.projects ?? [];
}

export async function uploadWorkspaceAsset(
  projectId: string,
  relativePath: string,
  file: Blob
): Promise<string> {
  const clean = relativePath.replace(/^\/+/, "");
  const res = await fetch(
    `/__branchcut/projects/${encodeURIComponent(projectId)}/${clean}`,
    {
      method: "PUT",
      body: file
    }
  );
  const data = (await res.json()) as { url?: string; error?: string };
  if (!res.ok || !data.url) {
    throw new Error(data.error ?? "에셋 저장 실패");
  }
  return data.url;
}

export async function runWorkspaceExport(
  projectId: string,
  target: "web" | "godot4",
  bundle: StoryBundle
): Promise<WorkspaceExportResponse> {
  const res = await fetch(
    `/__branchcut/projects/${encodeURIComponent(projectId)}/export`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target, createZip: true, bundle })
    }
  );
  const data = (await res.json()) as WorkspaceExportResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? "게임 내보내기 실패");
  }
  return data;
}
