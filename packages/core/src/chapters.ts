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
  const migrated: StoryBundle = {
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
  return { ...migrated, graph: { ...migrated.graph, chapters: layoutChapters(migrated) } };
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

/** Lay out chapter cards by reachable story flow, with stable rows for cycles and branches. */
export function layoutChapters(bundle: StoryBundle): Chapter[] {
  const chapters = bundle.graph.chapters ?? [];
  const ids = new Set(chapters.map((chapter) => chapter.id));
  const links = deriveChapterConnections(bundle).map((link) => [link.sourceChapterId, link.targetChapterId] as const);
  for (const edge of bundle.graph.chapterEdges ?? []) links.push([edge.sourceChapterId, edge.targetChapterId]);
  const adjacency = new Map(chapters.map((chapter) => [chapter.id, [] as string[]]));
  for (const [source, target] of links) if (ids.has(source) && ids.has(target)) adjacency.get(source)!.push(target);
  let nextIndex = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const groups: string[][] = [];
  const visit = (id: string) => {
    index.set(id, nextIndex);
    low.set(id, nextIndex++);
    stack.push(id);
    onStack.add(id);
    for (const target of adjacency.get(id) ?? []) {
      if (!index.has(target)) { visit(target); low.set(id, Math.min(low.get(id)!, low.get(target)!)); }
      else if (onStack.has(target)) low.set(id, Math.min(low.get(id)!, index.get(target)!));
    }
    if (low.get(id) === index.get(id)) {
      const group: string[] = [];
      while (stack.length) { const item = stack.pop()!; onStack.delete(item); group.push(item); if (item === id) break; }
      groups.push(group);
    }
  };
  for (const chapter of chapters) if (!index.has(chapter.id)) visit(chapter.id);
  const groupOf = new Map(groups.flatMap((group, groupIndex) => group.map((id) => [id, groupIndex] as const)));
  const incoming = new Map(groups.map((_, groupIndex) => [groupIndex, new Set<number>()]));
  for (const [source, target] of links) {
    const from = groupOf.get(source), to = groupOf.get(target);
    if (from !== undefined && to !== undefined && from !== to) incoming.get(to)!.add(from);
  }
  const depth = new Map<number, number>();
  const getDepth = (groupIndex: number): number => {
    const cached = depth.get(groupIndex);
    if (cached !== undefined) return cached;
    const parents = [...incoming.get(groupIndex)!];
    const value = parents.length ? Math.max(...parents.map((parent) => getDepth(parent) + 1)) : 0;
    depth.set(groupIndex, value);
    return value;
  };
  const rows = new Map<number, number>();
  return chapters.map((chapter) => {
    const column = getDepth(groupOf.get(chapter.id)!);
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    return { ...chapter, position: { x: column * 340, y: row * 240 } };
  });
}
