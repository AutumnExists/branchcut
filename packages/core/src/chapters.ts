import type { Chapter, GraphNode, StoryBundle } from "./types.js";

export function outgoingTargets(node: GraphNode): string[] {
  if (node.type === "scene") return [node.nextNodeId];
  if (node.type === "branch") return node.choices.map((choice) => choice.targetNodeId);
  if (node.type === "condition") return [...node.rules.map((rule) => rule.targetNodeId), node.defaultTargetNodeId];
  return [];
}

export function migrateChaptersIfNeeded(bundle: StoryBundle): StoryBundle {
  if (bundle.graph.chapters?.length) {
    const chapters = bundle.graph.chapters;
    return { ...bundle, graph: { ...bundle.graph, nodes: bundle.graph.nodes.map((node) => ({ ...node, chapterId: node.chapterId ?? chapters.find((chapter) => chapter.title === node.chapter)?.id ?? chapters[0]!.id })) } };
  }
  const tags = [...new Set(bundle.graph.nodes.map((node) => node.chapter?.trim()).filter((tag): tag is string => Boolean(tag)))];
  const needsDefault = bundle.graph.nodes.some((node) => !node.chapter?.trim()) || tags.length === 0;
  const chapters: Chapter[] = [
    ...(needsDefault ? [{ id: "ch_default", title: "기본 챕터", position: { x: 0, y: 100 } }] : []),
    ...tags.map((tag, index) => ({ id: `ch_tag_${index + 1}`, title: tag, position: { x: (index + (needsDefault ? 1 : 0)) * 340, y: 100 } }))
  ];
  const byTag = new Map(tags.map((tag, index) => [tag, `ch_tag_${index + 1}`]));
  return {
    ...bundle,
    graph: {
      ...bundle.graph,
      chapters,
      chapterEdges: bundle.graph.chapterEdges ?? [],
      nodes: bundle.graph.nodes.map((node) => ({
        ...node,
        chapterId: node.chapterId ?? byTag.get(node.chapter?.trim() ?? "") ?? chapters[0]!.id
      }))
    }
  };
}

export interface ChapterConnection {
  sourceChapterId: string;
  targetChapterId: string;
  links: Array<{ sourceNodeId: string; targetNodeId: string }>;
}

export function deriveChapterConnections(bundle: StoryBundle): ChapterConnection[] {
  const byId = new Map(bundle.graph.nodes.map((node) => [node.id, node]));
  const pairs = new Map<string, ChapterConnection>();
  for (const source of bundle.graph.nodes) {
    if (!source.chapterId) continue;
    for (const targetId of outgoingTargets(source)) {
      const target = byId.get(targetId);
      if (!target?.chapterId || target.chapterId === source.chapterId) continue;
      const key = `${source.chapterId}\0${target.chapterId}`;
      const pair = pairs.get(key) ?? { sourceChapterId: source.chapterId, targetChapterId: target.chapterId, links: [] };
      pair.links.push({ sourceNodeId: source.id, targetNodeId: target.id });
      pairs.set(key, pair);
    }
  }
  return [...pairs.values()];
}
