import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  MarkerType,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeTypes,
  type OnNodeDrag,
  type ReactFlowInstance
} from "@xyflow/react";
import {
  detectBackEdgeIds,
  outgoingTargets,
  MemoryStorageAdapter,
  validateBundle,
  type BranchNode,
  type ConditionNode,
  type GraphNode,
  type SceneNode
} from "@branchcut/core";
import { BranchCutPlayer } from "@branchcut/player";
import { loadBuiltInDemo } from "./demoBundle.js";
import {
  exportPortableBundle,
  exportZipPackage,
  importPortableBundle,
  importZipPackage,
  openProjectFolder,
  saveProjectFolder,
  supportsLocalFolderIO,
  writeAssetToProjectFolder,
  type DirectoryHandleLike
} from "./io.js";
import { loadProjectAssetBlobs, putAssetBlob } from "./assetBlobStore.js";
import { autoLayoutBundle } from "./layout.js";
import { clearSavedDraft, loadSavedDraft, useBundleHistory } from "./useHistory.js";
import { StoryNodeCard, type StoryNodeData } from "./components/StoryNode.js";
import { Toolbar, FlowToolbar } from "./components/Toolbar.js";
import { Inspector } from "./components/Inspector.js";
import { ValidationPanel } from "./components/ValidationPanel.js";
import {
  AssetLibraryModal,
  type AssetLibraryOpenRequest
} from "./components/AssetLibraryModal.js";
import { ProjectsModal } from "./components/ProjectsModal.js";
import { ProjectSettingsDialog } from "./components/ProjectSettings.js";
import { ExportModal } from "./components/ExportModal.js";
import { LocalizationPanel } from "./components/LocalizationPanel.js";
import { ChapterBoard } from "./ChapterBoard.js";
import {
  createWorkspaceProject,
  copyWorkspaceProject,
  deleteWorkspaceProject,
  fetchWorkspaceInfo,
  loadWorkspaceProject,
  runWorkspaceExport,
  saveWorkspaceProject,
  uploadWorkspaceAsset,
  workspaceAssetUrl,
  type ExportTargetInfo,
  type WorkspaceProjectItem
} from "./workspaceApi.js";

const LAST_WORKSPACE_PROJECT_KEY = "branchcut_last_workspace_project";
const EDITOR_UI_LOCALE_KEY = "branchcut_editor_ui_locale";

const nodeTypes: NodeTypes = {
  storyNode: StoryNodeCard
};

export const App: React.FC = () => {
  const initialDemo = useMemo(() => loadBuiltInDemo(), []);
  const initialBundle = useMemo(
    () => loadSavedDraft() ?? initialDemo.bundle,
    [initialDemo.bundle]
  );

  const {
    bundle,
    canUndo,
    canRedo,
    dirty,
    markClean,
    commit,
    replaceWithoutHistory,
    undo,
    redo
  } = useBundleHistory(initialBundle);

  const [assetUrlMap, setAssetUrlMap] = useState<Record<string, string>>(
    initialDemo.assetUrlMap
  );
  const [assetBlobMap, setAssetBlobMap] = useState<Record<string, Blob>>({});
  const [assetSizeMap, setAssetSizeMap] = useState<Record<string, number>>({});
  const [sourceLabel, setSourceLabel] = useState(initialDemo.sourceLabel);
  const [dirHandle, setDirHandle] = useState<DirectoryHandleLike | null>(null);
  const [workspaceAvailable, setWorkspaceAvailable] = useState(false);
  const [workspaceProjectsRoot, setWorkspaceProjectsRoot] = useState<string | undefined>(
    undefined
  );
  const [workspaceProjects, setWorkspaceProjects] = useState<WorkspaceProjectItem[]>([]);
  const [exportTargets, setExportTargets] = useState<ExportTargetInfo[]>([]);
  const [activeWorkspaceProjectId, setActiveWorkspaceProjectId] = useState<string | null>(
    null
  );
  const [projectsModalOpen, setProjectsModalOpen] = useState(false);
  const [projectSettingsOpen, setProjectSettingsOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"chapters" | "game" | "characters" | "assets" | "localization">("chapters");
  const [uiLocale, setUiLocale] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(EDITOR_UI_LOCALE_KEY);
      if (saved) return saved;
    } catch {
      // ignore storage errors
    }
    return initialBundle.project.locale;
  });
  const [currentChapterId, setCurrentChapterId] = useState<string | null>(null);
  const [externalLinkOpen, setExternalLinkOpen] = useState(false);
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance<Node<StoryNodeData>, Edge> | null>(null);
  const [nodeSearch, setNodeSearch] = useState("");
  const [focusNodeId, setFocusNodeId] = useState<string | null>(null);
  const [externalSource, setExternalSource] = useState("");
  const [externalTarget, setExternalTarget] = useState("");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialBundle.graph.startNodeId
  );
  const [dragPositions, setDragPositions] = useState<
    Record<string, { x: number; y: number }>
  >({});
  const [validationOpen, setValidationOpen] = useState(false);
  const [assetLibraryReq, setAssetLibraryReq] =
    useState<AssetLibraryOpenRequest | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [previewConfig, setPreviewConfig] = useState<{
    open: boolean;
    initialNodeId?: string;
    sessionKey: number;
  }>({ open: false, sessionKey: 0 });

  const previewStorage = useMemo(() => new MemoryStorageAdapter(), []);
  const english = uiLocale.toLowerCase().startsWith("en");

  const openWorkspaceProjectById = useCallback(
    async (projectId: string, silent = false) => {
      const loaded = await loadWorkspaceProject(projectId);
      clearSavedDraft();
      replaceWithoutHistory(loaded.bundle);
      setAssetUrlMap(loaded.assetUrlMap);
      setAssetBlobMap({});
      setAssetSizeMap(loaded.assetSizeMap);
      setDirHandle(null);
      setActiveWorkspaceProjectId(loaded.id);
      setSourceLabel(`워크스페이스: projects/${loaded.id}/`);
      setSelectedNodeId(loaded.bundle.graph.startNodeId);
      try {
        window.localStorage.setItem(LAST_WORKSPACE_PROJECT_KEY, loaded.id);
      } catch {
        // ignore storage quota errors
      }
      if (!silent) {
        setStatusToast(`'${loaded.bundle.project.title}' (projects/${loaded.id}/) 로드 완료`);
      }
    },
    [replaceWithoutHistory]
  );

  // Discover projects under branchcut/projects/ on startup
  useEffect(() => {
    let cancelled = false;
    void fetchWorkspaceInfo().then(async (info) => {
      if (cancelled) return;
      setWorkspaceAvailable(info.available);
      setWorkspaceProjectsRoot(info.projectsRoot);
      setWorkspaceProjects(info.projects);
      setExportTargets(info.targets);
      if (info.available && info.projects.length > 0) {
        let preferred: string | null = null;
        try {
          preferred = window.localStorage.getItem(LAST_WORKSPACE_PROJECT_KEY);
        } catch {
          preferred = null;
        }
        const match =
          info.projects.find((p) => p.id === preferred) ?? info.projects[0];
        if (match && !cancelled) {
          try {
            await openWorkspaceProjectById(match.id, true);
          } catch {
            // keep fallback demo if load fails
          }
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [openWorkspaceProjectById]);

  // Hydrate standalone browser IndexedDB cached blobs for active project
  useEffect(() => {
    let cancelled = false;
    void loadProjectAssetBlobs(bundle.project.id).then((cached) => {
      if (cancelled) return;
      if (Object.keys(cached.urls).length > 0) {
        setAssetUrlMap((prev) => ({ ...prev, ...cached.urls }));
        setAssetBlobMap((prev) => ({ ...prev, ...cached.blobs }));
        setAssetSizeMap((prev) => ({ ...prev, ...cached.sizes }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bundle.project.id]);

  const flashToast = useCallback((msg: string) => {
    setStatusToast(msg);
    setTimeout(() => {
      setStatusToast((cur) => (cur === msg ? null : cur));
    }, 3000);
  }, []);

  const resolveAssetUrl = useCallback(
    (relPath: string) => {
      if (assetUrlMap[relPath]) return assetUrlMap[relPath]!;
      if (activeWorkspaceProjectId && relPath.startsWith("assets/")) {
        return workspaceAssetUrl(activeWorkspaceProjectId, relPath);
      }
      return relPath;
    },
    [activeWorkspaceProjectId, assetUrlMap]
  );

  const handleRegisterAssetFile = useCallback(
    async (relativePath: string, file: File) => {
      // 1. In Workspace Project mode, save directly into branchcut/projects/<id>/assets/...
      if (activeWorkspaceProjectId) {
        const servedUrl = await uploadWorkspaceAsset(
          activeWorkspaceProjectId,
          relativePath,
          file
        );
        setAssetUrlMap((prev) => ({
          ...prev,
          [relativePath]: `${servedUrl}?t=${Date.now()}`
        }));
        setAssetBlobMap((prev) => ({ ...prev, [relativePath]: file }));
        setAssetSizeMap((prev) => ({ ...prev, [relativePath]: file.size }));
        return;
      }
      // 2. In External Local Folder mode, copy directly to assets/... on disk
      if (dirHandle) {
        await writeAssetToProjectFolder(dirHandle, relativePath, file);
      }
      // 3. Always persist in IndexedDB Blob store for browser-standalone durability
      await putAssetBlob(bundle.project.id, relativePath, file);
      // 4. Immediate ObjectURL preview + size tracking
      const url = URL.createObjectURL(file);
      setAssetUrlMap((prev) => ({ ...prev, [relativePath]: url }));
      setAssetBlobMap((prev) => ({ ...prev, [relativePath]: file }));
      setAssetSizeMap((prev) => ({ ...prev, [relativePath]: file.size }));
    },
    [activeWorkspaceProjectId, bundle.project.id, dirHandle]
  );

  const validation = useMemo(() => validateBundle(bundle), [bundle]);

  const totalAssetCount = useMemo(() => {
    const a = bundle.project.assets;
    return (
      Object.keys(a.characters).length +
      Object.keys(a.backgrounds).length +
      Object.keys(a.cutscenes).length +
      Object.keys(a.audio).length +
      Object.keys(bundle.project.variables).length
    );
  }, [bundle.project.assets, bundle.project.variables]);

  const issueCountsByNode = useMemo(() => {
    const map = new Map<string, { errors: number; warnings: number }>();
    for (const issue of validation.issues) {
      if (!issue.nodeId) continue;
      const cur = map.get(issue.nodeId) ?? { errors: 0, warnings: 0 };
      if (issue.severity === "error") cur.errors += 1;
      else cur.warnings += 1;
      map.set(issue.nodeId, cur);
    }
    return map;
  }, [validation.issues]);

  const rfNodes: Node<StoryNodeData>[] = useMemo(() => {
    const local = currentChapterId ? bundle.graph.nodes.filter((node) => node.chapterId === currentChapterId) : bundle.graph.nodes;
    const externalIds = new Set(currentChapterId ? local.flatMap(outgoingTargets).filter((id) => bundle.graph.nodes.some((node) => node.id === id && node.chapterId !== currentChapterId)) : []);
    const visible = [...local, ...bundle.graph.nodes.filter((node) => externalIds.has(node.id))];
    const chapterById = new Map(bundle.graph.chapters?.map((ch) => [ch.id, ch]) ?? []);
    return visible.map((node, index) => {
      const counts = issueCountsByNode.get(node.id) ?? { errors: 0, warnings: 0 };
      const beatCount =
        node.type === "scene" || node.type === "ending"
          ? bundle.scenes[node.sceneRef]?.beats.length
          : undefined;
      return {
        id: node.id,
        type: "storyNode",
        position: dragPositions[node.id] ?? node.position ?? { x: index * 280, y: 120 },
        selected: node.id === selectedNodeId,
        draggable: !(currentChapterId && node.chapterId !== currentChapterId),
        data: {
          node,
          isStart: node.id === bundle.graph.startNodeId,
          beatCount,
          errorCount: counts.errors,
          warningCount: counts.warnings,
          chapterTitle: chapterById.get(node.chapterId ?? "")?.title,
          chapterColor: chapterById.get(node.chapterId ?? "")?.color,
          external: Boolean(currentChapterId && node.chapterId !== currentChapterId),
          english,
          inbound: currentChapterId ? bundle.graph.nodes.filter((source) => source.chapterId !== currentChapterId && outgoingTargets(source).includes(node.id)).map((source) => chapterById.get(source.chapterId ?? "")?.title ?? source.chapterId ?? "?") : []
        }
      };
    });
  }, [bundle, dragPositions, issueCountsByNode, selectedNodeId, currentChapterId, english]);

  // Search by ID: once the node is on the canvas (its chapter may have just switched), pan to it.
  useEffect(() => {
    if (!focusNodeId || !rfInstance || !rfNodes.some((n) => n.id === focusNodeId)) return;
    const id = focusNodeId;
    setFocusNodeId(null);
    // next frame: a node rendered by a chapter switch is measured only after paint
    requestAnimationFrame(() => {
      void rfInstance.fitView({ nodes: [{ id }], duration: 400, maxZoom: 1.2 });
    });
  }, [focusNodeId, rfInstance, rfNodes]);

  const rfEdges: Edge[] = useMemo(() => {
    const edges: Edge[] = [];
    const existingIds = new Set(bundle.graph.nodes.map((n) => n.id));
    const backEdges = detectBackEdgeIds(bundle.graph);

    const makeEdge = (
      id: string,
      source: string,
      sourceHandle: string,
      target: string,
      color: string,
      baseLabel?: string
    ): Edge => {
      const isBack = backEdges.has(id);
      const stroke = isBack ? "#ec4899" : color;
      return {
        id,
        source,
        sourceHandle,
        target,
        type: isBack ? "default" : "smoothstep",
        animated: isBack,
        label: isBack ? (baseLabel ? `↺ ${baseLabel}` : "↺ 루프") : baseLabel,
        labelStyle: {
          fill: isBack ? "#fbcfe8" : "#cbd5e1",
          fontSize: 10,
          fontWeight: 700
        },
        labelBgStyle: {
          fill: isBack ? "rgba(131, 24, 67, 0.85)" : "rgba(15, 23, 42, 0.85)",
          rx: 4
        },
        style: {
          stroke,
          strokeWidth: isBack ? 2.4 : 2,
          strokeDasharray: isBack ? "6 4" : undefined
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke }
      };
    };

    for (const node of bundle.graph.nodes) {
      if (node.type === "scene" && existingIds.has(node.nextNodeId)) {
        edges.push(
          makeEdge(
            `${node.id}->${node.nextNodeId}`,
            node.id,
            "next",
            node.nextNodeId,
            "#60a5fa"
          )
        );
      } else if (node.type === "branch") {
        for (const c of node.choices) {
          if (!existingIds.has(c.targetNodeId)) continue;
          edges.push(
            makeEdge(
              `${node.id}:${c.id}->${c.targetNodeId}`,
              node.id,
              c.id,
              c.targetNodeId,
              "#f59e0b"
            )
          );
        }
      } else if (node.type === "condition") {
        for (const r of node.rules) {
          if (!existingIds.has(r.targetNodeId)) continue;
          edges.push(
            makeEdge(
              `${node.id}:${r.id}->${r.targetNodeId}`,
              node.id,
              r.id,
              r.targetNodeId,
              "#a855f7",
              r.label || "IF"
            )
          );
        }
        if (existingIds.has(node.defaultTargetNodeId)) {
          edges.push(
            makeEdge(
              `${node.id}:default->${node.defaultTargetNodeId}`,
              node.id,
              "default",
              node.defaultTargetNodeId,
              "#38bdf8",
              "Else"
            )
          );
        }
      }
    }
    if (currentChapterId) return edges.filter((edge) => bundle.graph.nodes.find((node) => node.id === edge.source)?.chapterId === currentChapterId);
    return edges;
  }, [bundle.graph, currentChapterId]);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      if (currentChapterId && bundle.graph.nodes.find((node) => node.id === conn.source)?.chapterId !== currentChapterId) return;
      commit((prev) => ({
        ...prev,
        graph: {
          ...prev.graph,
          nodes: prev.graph.nodes.map((n) => {
            if (n.id !== conn.source) return n;
            if (n.type === "scene") {
              return { ...(n as SceneNode), nextNodeId: conn.target! };
            }
            if (n.type === "branch" && conn.sourceHandle) {
              return {
                ...(n as BranchNode),
                choices: (n as BranchNode).choices.map((c) =>
                  c.id === conn.sourceHandle ? { ...c, targetNodeId: conn.target! } : c
                )
              };
            }
            if (n.type === "condition" && conn.sourceHandle) {
              const condNode = n as ConditionNode;
              if (conn.sourceHandle === "default") {
                return { ...condNode, defaultTargetNodeId: conn.target! };
              }
              return {
                ...condNode,
                rules: condNode.rules.map((r) =>
                  r.id === conn.sourceHandle ? { ...r, targetNodeId: conn.target! } : r
                )
              };
            }
            return n;
          })
        }
      }));
    },
    [commit, currentChapterId, bundle.graph.nodes]
  );

  const handleNodesChange = useCallback((changes: NodeChange<Node<StoryNodeData>>[]) => {
    const posUpdates: Record<string, { x: number; y: number }> = {};
    let hasPos = false;
    for (const ch of changes) {
      if (ch.type === "position" && ch.position) {
        posUpdates[ch.id] = ch.position;
        hasPos = true;
      }
    }
    if (hasPos) {
      setDragPositions((prev) => ({ ...prev, ...posUpdates }));
    }
  }, []);

  const handleNodeDragStop: OnNodeDrag<Node<StoryNodeData>> = useCallback(
    (_event, dragged) => {
      if (currentChapterId && bundle.graph.nodes.find((node) => node.id === dragged.id)?.chapterId !== currentChapterId) return;
      setDragPositions((prev) => {
        const next = { ...prev };
        delete next[dragged.id];
        return next;
      });
      commit((prev) => ({
        ...prev,
        graph: {
          ...prev.graph,
          nodes: prev.graph.nodes.map((n) =>
            n.id === dragged.id
              ? {
                  ...n,
                  position: {
                    x: Math.round(dragged.position.x),
                    y: Math.round(dragged.position.y)
                  }
                }
              : n
          )
        }
      }));
    },
    [commit, currentChapterId, bundle.graph.nodes]
  );

  const handleAddNode = useCallback(
    (kind: "scene" | "branch" | "condition" | "game_over" | "ending") => {
      const suffix = Date.now().toString(36).slice(-4);
      const id =
        kind === "scene"
          ? `scene_${suffix}`
          : kind === "branch"
          ? `branch_${suffix}`
          : kind === "condition"
          ? `cond_${suffix}`
          : kind === "game_over"
          ? `trap_${suffix}`
          : `ending_${suffix}`;

      const maxX = bundle.graph.nodes.reduce(
        (acc, n) => Math.max(acc, n.position?.x ?? 0),
        0
      );
      const pos = { x: maxX + 280, y: 180 };

      commit((prev) => {
        const scenes = { ...prev.scenes };
        let newNode: GraphNode;

        if (kind === "scene") {
          const sceneRef = `scenes/${id}.json`;
          scenes[sceneRef] = {
            schemaVersion: "0.2.0",
            id,
            beats: [{ type: "vn", speaker: null, text: "새 씬 대사를 입력하세요." }]
          };
          newNode = {
            id,
            type: "scene",
            title: "새 씬",
            sceneRef,
            nextNodeId: prev.graph.startNodeId,
            position: pos
          };
        } else if (kind === "branch") {
          newNode = {
            id,
            type: "branch",
            title: "새 분기점",
            prompt: "어떻게 행동할까?",
            choices: [
              {
                id: `c_${suffix}_1`,
                text: "선택지 1",
                targetNodeId: prev.graph.startNodeId
              }
            ],
            position: pos
          };
        } else if (kind === "condition") {
          const firstVar = Object.keys(prev.project.variables)[0];
          newNode = {
            id,
            type: "condition",
            title: "자동 조건 분기",
            rules: firstVar
              ? [
                  {
                    id: `r_${suffix}_1`,
                    label: `${prev.project.variables[firstVar]?.label ?? firstVar} >= 10`,
                    conditions: [{ variableId: firstVar, op: ">=", value: 10 }],
                    targetNodeId: prev.graph.startNodeId
                  }
                ]
              : [],
            defaultTargetNodeId: prev.graph.startNodeId,
            position: pos
          };
        } else {
          const sceneRef = `scenes/${id}.json`;
          scenes[sceneRef] = {
            schemaVersion: "0.2.0",
            id,
            beats: [
              {
                type: "vn",
                speaker: null,
                text:
                  kind === "game_over"
                    ? "함정에 걸렸습니다."
                    : "새로운 결말에 도달했습니다."
              }
            ]
          };
          newNode = {
            id,
            type: "ending",
            endingType: kind,
            endingCode: `${kind === "game_over" ? "TRAP" : "END"}_${suffix.toUpperCase()}`,
            title: kind === "game_over" ? "새 함정 (Game Over)" : "새 스토리 엔딩",
            sceneRef,
            position: pos
          };
        }

        return {
          ...prev,
          graph: {
            ...prev.graph,
            nodes: [...prev.graph.nodes, { ...newNode, chapterId: currentChapterId ?? prev.graph.chapters?.[0]?.id }]
          },
          scenes
        };
      });

      setSelectedNodeId(id);
    },
    [bundle.graph.nodes, commit, currentChapterId]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (bundle.graph.nodes.length <= 1) {
        flashToast("최소 1개의 노드가 필요합니다.");
        return;
      }
      commit((prev) => {
        const remaining = prev.graph.nodes.filter((n) => n.id !== nodeId);
        const startNodeId =
          prev.graph.startNodeId === nodeId
            ? remaining[0]!.id
            : prev.graph.startNodeId;
        return {
          ...prev,
          graph: {
            ...prev.graph,
            startNodeId,
            nodes: remaining
          }
        };
      });
      setSelectedNodeId(null);
    },
    [bundle.graph.nodes.length, commit, flashToast]
  );

  const handleOpenFolder = async () => {
    try {
      const opened = await openProjectFolder();
      replaceWithoutHistory(opened.bundle);
      setAssetUrlMap(opened.assetUrlMap);
      setAssetBlobMap(opened.assetBlobMap);
      setAssetSizeMap(opened.assetSizeMap);
      setDirHandle(opened.dirHandle);
      setActiveWorkspaceProjectId(null);
      setSourceLabel(`외부 폴더: ${opened.dirHandle.name}`);
      setSelectedNodeId(opened.bundle.graph.startNodeId);
      flashToast(`'${opened.dirHandle.name}' 폴더를 열었습니다.`);
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        flashToast(`폴더 열기 실패: ${String(err)}`);
      }
    }
  };

  const handleSaveDirect = async () => {
    if (activeWorkspaceProjectId) {
      try {
        const updatedList = await saveWorkspaceProject(activeWorkspaceProjectId, bundle);
        setWorkspaceProjects(updatedList);
        markClean();
        flashToast(`projects/${activeWorkspaceProjectId}/ 폴더에 저장했습니다.`);
      } catch (err) {
        flashToast(`저장 실패: ${String(err)}`);
      }
      return;
    }
    if (!dirHandle) return;
    try {
      await saveProjectFolder(dirHandle, bundle);
      markClean();
      flashToast(`'${dirHandle.name}' 폴더에 Git 친화 JSON으로 저장했습니다.`);
    } catch (err) {
      flashToast(`저장 실패: ${String(err)}`);
    }
  };

  const handleCreateWorkspaceProject = async (id: string, title: string) => {
    const created = await createWorkspaceProject(id, title);
    setWorkspaceProjects(created.projects);
    clearSavedDraft();
    replaceWithoutHistory(created.bundle);
    setAssetUrlMap({});
    setAssetBlobMap({});
    setAssetSizeMap({});
    setDirHandle(null);
    setActiveWorkspaceProjectId(created.id);
    setSourceLabel(`워크스페이스: projects/${created.id}/`);
    setSelectedNodeId(created.bundle.graph.startNodeId);
    try {
      window.localStorage.setItem(LAST_WORKSPACE_PROJECT_KEY, created.id);
    } catch {
      // ignore
    }
    flashToast(`새 게임 프로젝트 'projects/${created.id}/' 생성 완료!`);
  };

  const handleImportPackage = async (file: File) => {
    try {
      if (file.name.toLowerCase().endsWith(".zip")) {
        const imported = await importZipPackage(file);
        for (const [rel, blob] of Object.entries(imported.assetBlobMap)) {
          await putAssetBlob(imported.bundle.project.id, rel, blob);
        }
        replaceWithoutHistory(imported.bundle);
        setAssetUrlMap(imported.assetUrlMap);
        setAssetBlobMap(imported.assetBlobMap);
        setAssetSizeMap(imported.assetSizeMap);
        setDirHandle(null);
        setActiveWorkspaceProjectId(null);
        setSourceLabel(`ZIP 패키지: ${file.name}`);
        setSelectedNodeId(imported.bundle.graph.startNodeId);
        flashToast(`'${file.name}' ZIP 패키지와 에셋을 불러왔습니다.`);
      } else {
        const imported = await importPortableBundle(file);
        replaceWithoutHistory(imported);
        setDirHandle(null);
        setActiveWorkspaceProjectId(null);
        setSourceLabel(`JSON 번들: ${file.name}`);
        setSelectedNodeId(imported.graph.startNodeId);
        flashToast(`'${file.name}' 번들을 불러왔습니다.`);
      }
    } catch (err) {
      flashToast(`불러오기 실패: ${String(err)}`);
    }
  };

  const handleExportZip = async () => {
    try {
      await exportZipPackage(bundle, assetBlobMap, assetUrlMap);
      flashToast("에셋이 포함된 .branchcut.zip 패키지를 내보냈습니다.");
    } catch (err) {
      flashToast(`ZIP 내보내기 실패: ${String(err)}`);
    }
  };

  const handleLoadDemo = () => {
    clearSavedDraft();
    const demo = loadBuiltInDemo();
    replaceWithoutHistory(demo.bundle);
    setAssetUrlMap(demo.assetUrlMap);
    setAssetBlobMap({});
    setAssetSizeMap({});
    setDirHandle(null);
    setActiveWorkspaceProjectId(null);
    setSourceLabel(demo.sourceLabel);
    setSelectedNodeId(demo.bundle.graph.startNodeId);
    flashToast("내장 3분 샘플(demo-escape)을 불러왔습니다.");
  };

  const openPreview = (nodeId?: string) => {
    previewStorage.clearAll(bundle.project.id);
    setPreviewConfig((p) => ({
      open: true,
      initialNodeId: nodeId,
      sessionKey: p.sessionKey + 1
    }));
  };

  return (
    <div className="ed-root">
      <Toolbar
        english={english}
        projectTitle={bundle.project.title}
        sourceLabel={sourceLabel}
        dirty={dirty}
        canSaveDirect={Boolean(activeWorkspaceProjectId || dirHandle)}
        workspaceProjectCount={workspaceProjects.length}
        supportsFolderIO={supportsLocalFolderIO()}
        selectedNodeId={selectedNodeId}
        errorCount={validation.errors.length}
        warningCount={validation.warnings.length}
        validationOpen={validationOpen}
        onOpenProjects={async () => {
          const info = await fetchWorkspaceInfo();
          setWorkspaceAvailable(info.available);
          setWorkspaceProjectsRoot(info.projectsRoot);
          setWorkspaceProjects(info.projects);
          setExportTargets(info.targets);
          setProjectsModalOpen(true);
        }}
        onOpenProjectSettings={() => setProjectSettingsOpen(true)}
        onOpenExportModal={async () => {
          const info = await fetchWorkspaceInfo();
          setWorkspaceAvailable(info.available);
          setExportTargets(info.targets);
          setExportModalOpen(true);
        }}
        onOpenFolder={handleOpenFolder}
        onSaveDirect={handleSaveDirect}
        onImportPackage={handleImportPackage}
        onExportZip={handleExportZip}
        onExportJson={() => {
          exportPortableBundle(bundle);
          flashToast("포터블 .branchcut.json 번들을 내보냈습니다.");
        }}
        onLoadDemo={handleLoadDemo}
        onToggleValidation={() => setValidationOpen((o) => !o)}
        onPlayFromStart={() => openPreview(undefined)}
        onPlayFromSelected={() => {
          if (selectedNodeId) openPreview(selectedNodeId);
        }}
      />
      <nav className="ed-header-row ch-tabs" aria-label={english ? "Editor views" : "편집기 보기"}>
        <button type="button" aria-current={activeTab === "chapters" ? "page" : undefined} onClick={() => { setActiveTab("chapters"); setCurrentChapterId(null); }}>
          {english ? "Chapters" : "챕터 설정"}
        </button>
        <button type="button" aria-current={activeTab === "game" ? "page" : undefined} onClick={() => { setActiveTab("game"); setCurrentChapterId(null); }}>
          {english ? "Game Flow" : "게임 구성"}
        </button>
        <button type="button" aria-current={activeTab === "characters" ? "page" : undefined} onClick={() => setActiveTab("characters")}>
          {english ? "Characters" : "등장 인물"}
        </button>
        <button type="button" aria-current={activeTab === "assets" ? "page" : undefined} onClick={() => setActiveTab("assets")}>
          {english ? "Cutscene Assets" : "컷신 에셋"}
        </button>
        <button type="button" aria-current={activeTab === "localization" ? "page" : undefined} onClick={() => setActiveTab("localization")}>
          {english ? "Localization" : "다국어"}
        </button>
        <select
          aria-label={english ? "Editor UI Language" : "에디터 UI 언어"}
          title={
            english
              ? "Editor interface language only (story content uses each project's Authoring Language)"
              : "에디터 UI 언어만 전환 (노드·대사는 프로젝트 원문 언어로 표시)"
          }
          value={english ? "en-US" : "ko-KR"}
          onChange={(e) => {
            const next = e.target.value;
            setUiLocale(next);
            try {
              window.localStorage.setItem(EDITOR_UI_LOCALE_KEY, next);
            } catch {
              // ignore storage errors
            }
          }}
        >
          <option value="ko-KR">한국어</option>
          <option value="en-US">English</option>
        </select>
      </nav>
      {activeTab === "game" && (
        <FlowToolbar
          english={english}
          canUndo={canUndo}
          canRedo={canRedo}
          totalAssetCount={totalAssetCount}
          onUndo={undo}
          onRedo={redo}
          onOpenAssetLibrary={() => setAssetLibraryReq({ tab: "characters" })}
          onAddNode={handleAddNode}
          onAutoLayout={() => {
            commit((prev) => autoLayoutBundle(prev));
            flashToast("순서도를 자동 정렬했습니다.");
          }}
        />
      )}


      {activeTab === "chapters" && !currentChapterId ? <ChapterBoard bundle={bundle} english={english} onUpdate={commit} onOpen={(id) => { setCurrentChapterId(id); setActiveTab("game"); setSelectedNodeId(null); }} onSelectNode={(id, nodeId) => { setCurrentChapterId(id); setActiveTab("game"); setSelectedNodeId(nodeId); }} /> : activeTab === "localization" ? <LocalizationPanel bundle={bundle} english={english} onUpdateBundle={commit} onNotify={flashToast} /> : activeTab === "characters" || activeTab === "assets" ? <AssetLibraryModal key={activeTab} embedded bundle={bundle} english={english} initialTab={activeTab === "characters" ? "characters" : "all"} resolveAssetUrl={resolveAssetUrl} assetSizeMap={assetSizeMap} hasLocalDir={Boolean(activeWorkspaceProjectId || dirHandle)} onRegisterAssetFile={handleRegisterAssetFile} onUpdateBundle={commit} onJumpToNode={(id) => { setActiveTab("game"); setCurrentChapterId(null); setSelectedNodeId(id); }} onNotify={flashToast} onClose={() => setActiveTab("game")} /> : <><div className="ed-workspace">
        {currentChapterId && <div className="ch-breadcrumb"><button onClick={() => { setCurrentChapterId(null); setActiveTab("chapters"); }}>{english ? "← Chapters" : "← 챕터 설정"}</button><select value={currentChapterId} onChange={(e) => { setCurrentChapterId(e.target.value); setSelectedNodeId(null); }}>{bundle.graph.chapters?.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}</select></div>}
        <div className="ed-canvas-wrap">
          {currentChapterId && <div className="ch-external-tool"><button className="ed-btn" onClick={() => setExternalLinkOpen((open) => !open)}>{english ? "+ Reference Another Chapter" : "+ 다른 챕터 노드 참조"}</button>{externalLinkOpen && <div className="ch-external-form"><label>{english ? "Source output" : "연결 출발점"}<select value={externalSource} onChange={(e) => setExternalSource(e.target.value)}><option value="">{english ? "Choose source and output" : "출발 노드와 출력을 선택"}</option>{bundle.graph.nodes.filter((node) => node.chapterId === currentChapterId).flatMap((node) => node.type === "scene" ? [{ value: `${node.id}|next`, label: `${node.title} → 다음` }] : node.type === "branch" ? node.choices.map((choice) => ({ value: `${node.id}|${choice.id}`, label: `${node.title} → ${choice.text}` })) : node.type === "condition" ? [...node.rules.map((rule) => ({ value: `${node.id}|${rule.id}`, label: `${node.title} → ${rule.label ?? rule.id}` })), { value: `${node.id}|default`, label: `${node.title} → 기본` }] : []).map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label><label>{english ? "Target node" : "대상 노드"}<select value={externalTarget} onChange={(e) => setExternalTarget(e.target.value)}><option value="">{english ? "Choose another chapter node" : "다른 챕터의 노드를 선택"}</option>{bundle.graph.chapters?.filter((chapter) => chapter.id !== currentChapterId).map((chapter) => <optgroup key={chapter.id} label={chapter.title}>{bundle.graph.nodes.filter((node) => node.chapterId === chapter.id).map((node) => <option key={node.id} value={node.id}>{node.title} ({node.id})</option>)}</optgroup>)}</select></label><button className="ed-btn ed-btn-primary" disabled={!externalSource || !externalTarget} onClick={() => { const [source, sourceHandle] = externalSource.split("|"); handleConnect({ source: source!, sourceHandle: sourceHandle!, target: externalTarget, targetHandle: null }); setExternalLinkOpen(false); setExternalSource(""); setExternalTarget(""); }}>{english ? "Connect" : "연결"}</button></div>}</div>}
          <form
            className="ed-node-search"
            onSubmit={(e) => {
              e.preventDefault();
              const id = nodeSearch.trim();
              const target = bundle.graph.nodes.find((n) => n.id === id);
              if (!target) {
                flashToast(english ? `No node with ID '${id}'.` : `'${id}' ID의 노드가 없습니다.`);
                return;
              }
              if (currentChapterId && target.chapterId !== currentChapterId) {
                setCurrentChapterId(target.chapterId ?? null);
              }
              setSelectedNodeId(target.id);
              setFocusNodeId(target.id);
            }}
          >
            <input
              type="search"
              list="ed-node-ids"
              aria-label={english ? "Search by ID" : "노드 ID로 찾기"}
              placeholder={english ? "Search by ID" : "노드 ID로 찾기"}
              value={nodeSearch}
              onChange={(e) => setNodeSearch(e.target.value)}
            />
            <datalist id="ed-node-ids">
              {bundle.graph.nodes.map((n) => (
                <option key={n.id} value={n.id} />
              ))}
            </datalist>
            <button type="submit" className="ed-btn" disabled={!nodeSearch.trim()}>
              {english ? "Go" : "이동"}
            </button>
          </form>
          <ReactFlow
            nodes={rfNodes}
            edges={rfEdges}
            nodeTypes={nodeTypes}
            onInit={setRfInstance}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            onNodeClick={(_e, node) => setSelectedNodeId(node.id)}
            onNodeDoubleClick={(_e, node) => { const target = bundle.graph.nodes.find((n) => n.id === node.id); if (currentChapterId && target?.chapterId !== currentChapterId) { setCurrentChapterId(target?.chapterId ?? null); setSelectedNodeId(node.id); } }}
            onPaneClick={() => setSelectedNodeId(null)}
            onNodesChange={handleNodesChange}
            onNodeDragStop={handleNodeDragStop}
            onConnect={handleConnect}
            colorMode="dark"
          >
            <Background gap={22} size={1} color="#1e293b" />
            <Controls />
            <MiniMap
              nodeColor={(n) => {
                const d = n.data as StoryNodeData;
                if (d.node.type === "branch") return "#f59e0b";
                if (d.node.type === "condition") return "#a855f7";
                if (d.node.type === "ending") {
                  return d.node.endingType === "game_over" ? "#ef4444" : "#10b981";
                }
                return "#3b82f6";
              }}
              maskColor="rgba(9, 13, 24, 0.7)"
            />
          </ReactFlow>

          {validationOpen && (
            <ValidationPanel
              validation={validation}
              onSelectNode={(id) => setSelectedNodeId(id)}
              onClose={() => setValidationOpen(false)}
            />
          )}

          {statusToast && <div className="ed-toast">{statusToast}</div>}
        </div>

        <Inspector
          bundle={bundle}
          english={english}
          selectedNodeId={selectedNodeId}
          resolveAssetUrl={resolveAssetUrl}
          onUpdateBundle={commit}
          onDeleteNode={currentChapterId && bundle.graph.nodes.find((n) => n.id === selectedNodeId)?.chapterId !== currentChapterId ? () => {} : handleDeleteNode}
          readOnly={Boolean(currentChapterId && bundle.graph.nodes.find((n) => n.id === selectedNodeId)?.chapterId !== currentChapterId)}
          onNavigateChapter={(id) => setCurrentChapterId(id)}
          onNavigateNode={(chapterId, nodeId) => { setCurrentChapterId(chapterId); setSelectedNodeId(nodeId); }}
          onOpenAssetLibrary={(req) => setAssetLibraryReq(req)}
        />
      </div></>}

      {/* Unified Asset & Character Library Modal */}
      {assetLibraryReq && (
        <AssetLibraryModal
          bundle={bundle}
          english={english}
          initialTab={assetLibraryReq.tab}
          focusCharacterId={assetLibraryReq.focusCharacterId}
          resolveAssetUrl={resolveAssetUrl}
          assetSizeMap={assetSizeMap}
          hasLocalDir={Boolean(activeWorkspaceProjectId || dirHandle)}
          onRegisterAssetFile={handleRegisterAssetFile}
          onUpdateBundle={commit}
          onJumpToNode={(nodeId) => setSelectedNodeId(nodeId)}
          onNotify={flashToast}
          onAssetCreated={assetLibraryReq.onAssetCreated}
          onClose={() => setAssetLibraryReq(null)}
        />
      )}

      {/* Multi-Project Workspace Manager Modal */}
      {projectsModalOpen && (
        <ProjectsModal
          workspaceAvailable={workspaceAvailable}
          projectsRoot={workspaceProjectsRoot}
          projects={workspaceProjects}
          activeWorkspaceProjectId={activeWorkspaceProjectId}
          onSelectProject={async (id) => {
            await openWorkspaceProjectById(id, false);
          }}
          onCreateProject={handleCreateWorkspaceProject}
          onCopyProject={async (sourceId, id) => { const copiedId = await copyWorkspaceProject(sourceId, id); const info = await fetchWorkspaceInfo(); setWorkspaceProjects(info.projects); await openWorkspaceProjectById(copiedId, false); }}
          onDeleteProject={async (id) => {
            const res = await deleteWorkspaceProject(id);
            setWorkspaceProjects(res.projects);
            if (window.localStorage.getItem(LAST_WORKSPACE_PROJECT_KEY) === id) {
              window.localStorage.removeItem(LAST_WORKSPACE_PROJECT_KEY);
            }
            return res.deletedPath;
          }}
          onLoadDemo={handleLoadDemo}
          onClose={() => setProjectsModalOpen(false)}
        />
      )}

      {projectSettingsOpen && (
        <ProjectSettingsDialog
          bundle={bundle}
          english={english}
          resolveAssetUrl={resolveAssetUrl}
          onUpdateBundle={commit}
          onClose={() => setProjectSettingsOpen(false)}
        />
      )}

      {/* Universal Release Exporter Modal */}
      {exportModalOpen && (
        <ExportModal
          bundle={bundle}
          validation={validation}
          workspaceAvailable={workspaceAvailable}
          activeWorkspaceProjectId={activeWorkspaceProjectId}
          targets={exportTargets}
          onRunWorkspaceExport={async (target) => {
            if (!activeWorkspaceProjectId) {
              throw new Error("활성 워크스페이스 프로젝트가 없습니다.");
            }
            const res = await runWorkspaceExport(activeWorkspaceProjectId, target, bundle);
            markClean();
            flashToast(`클린 ${target.toUpperCase()} 배포판 생성 완료 (${res.copiedFiles.length}개 파일)`);
            return res;
          }}
          onClose={() => setExportModalOpen(false)}
        />
      )}

      {/* Embedded Live Play Preview Modal */}
      {previewConfig.open && (
        <div className="ed-preview-backdrop">
          <div className="ed-preview-shell">
            <BranchCutPlayer
              key={previewConfig.sessionKey}
              bundle={bundle}
              initialNodeId={previewConfig.initialNodeId}
              ignoreUnlockGate={Boolean(previewConfig.initialNodeId)}
              showDebugHud={true}
              resolveAssetUrl={resolveAssetUrl}
              storage={previewStorage}
              renderNodePanel={({ nodeId, sceneRef, beatIndex }) => (
                <Inspector
                  bundle={bundle}
                  english={english}
                  selectedNodeId={nodeId}
                  resolveAssetUrl={resolveAssetUrl}
                  onUpdateBundle={commit}
                  onDeleteNode={() => {}}
                  onOpenAssetLibrary={(req) => setAssetLibraryReq(req)}
                  preview={{ sceneRef, beatIndex }}
                />
              )}
              onClose={() => setPreviewConfig((p) => ({ ...p, open: false }))}
            />
          </div>
        </div>
      )}
    </div>
  );
};
