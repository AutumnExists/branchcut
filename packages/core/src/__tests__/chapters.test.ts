import { describe, expect, it } from "vitest";
import { deriveChapterConnections, layoutChapters, migrateBundle } from "../index.js";

describe("chapter migration and connections", () => {
  const legacy = {
    project: { schemaVersion: "0.2.0", id: "legacy", title: "Legacy" },
    graph: { schemaVersion: "0.2.0", startNodeId: "a", nodes: [
      { id: "a", type: "scene", title: "A", chapter: "first", sceneRef: "scenes/a.json", nextNodeId: "b" },
      { id: "b", type: "ending", title: "B", chapter: "second", endingType: "ending", endingCode: "B", sceneRef: "scenes/b.json" }
    ] },
    scenes: { "scenes/a.json": { schemaVersion: "0.2.0", id: "a", beats: [] }, "scenes/b.json": { schemaVersion: "0.2.0", id: "b", beats: [] } }
  };
  it("preserves legacy nodes while assigning chapter IDs", () => {
    const migrated = migrateBundle(legacy);
    expect(migrated.graph.chapters?.map((ch) => ch.title)).toEqual(["first", "second"]);
    expect(migrated.graph.nodes.map((node) => node.chapterId)).toEqual(["ch_tag_1", "ch_tag_2"]);
    expect(migrated.graph.nodes.map((node) => node.chapter)).toEqual(["first", "second"]);
  });
  it("counts actual cross-chapter node links separately from plans", () => {
    const migrated = migrateBundle(legacy);
    migrated.graph.chapterEdges = [{ id: "plan", sourceChapterId: "ch_tag_1", targetChapterId: "ch_tag_2" }];
    expect(deriveChapterConnections(migrated)).toEqual([{ sourceChapterId: "ch_tag_1", targetChapterId: "ch_tag_2", links: [{ sourceNodeId: "a", targetNodeId: "b" }] }]);
  });
  it("places flow left to right without overlapping cards", () => {
    const migrated = migrateBundle(legacy);
    const positions = layoutChapters(migrated).map((chapter) => chapter.position);
    expect(positions[1]!.x).toBeGreaterThan(positions[0]!.x);
    expect(new Set(positions.map(({ x, y }) => `${x},${y}`)).size).toBe(positions.length);
  });
  it("keeps distinct coordinates when chapters form a loop", () => {
    const migrated = migrateBundle(legacy);
    migrated.graph.nodes[1] = { id: "b", type: "scene", title: "B", chapterId: "ch_tag_2", sceneRef: "scenes/b.json", nextNodeId: "a" };
    const positions = layoutChapters(migrated).map((chapter) => chapter.position);
    expect(new Set(positions.map(({ x, y }) => `${x},${y}`)).size).toBe(positions.length);
  });
});
