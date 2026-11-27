import {
  getImageAssetPath,
  resolveCharacterExpressionPath,
  type GraphNode,
  type StoryBundle
} from "@branchcut/core";
import type { AssetUrlResolver } from "./audio.js";

/**
 * Lookahead image preloader: preloads all backgrounds, character expressions,
 * and cutscene images referenced by the active node and its 1-hop outgoing nodes.
 */
export class AssetPreloader {
  private readonly loaded = new Set<string>();
  private readonly resolveUrl: AssetUrlResolver;

  constructor(resolveUrl: AssetUrlResolver = (p) => p) {
    this.resolveUrl = resolveUrl;
  }

  public preloadAroundNode(bundle: StoryBundle, nodeId: string): void {
    if (typeof Image === "undefined") return;
    const nodeMap = new Map<string, GraphNode>();
    for (const n of bundle.graph.nodes) nodeMap.set(n.id, n);

    const current = nodeMap.get(nodeId);
    if (!current) return;

    const targetIds = new Set<string>([nodeId]);
    if (current.type === "scene") {
      targetIds.add(current.nextNodeId);
    } else if (current.type === "branch") {
      for (const c of current.choices) targetIds.add(c.targetNodeId);
    }

    const paths = new Set<string>();
    const assets = bundle.project.assets;

    for (const id of targetIds) {
      const node = nodeMap.get(id);
      if (!node) continue;

      if (node.type === "branch" && node.stageSnapshot) {
        const bgPath = node.stageSnapshot.bg
          ? getImageAssetPath(assets.backgrounds[node.stageSnapshot.bg])
          : null;
        if (bgPath) paths.add(bgPath);
        for (const c of node.stageSnapshot.characters ?? []) {
          const p = resolveCharacterExpressionPath(assets.characters[c.id], c.expression);
          if (p) paths.add(p);
        }
      }

      if (node.type === "scene" || node.type === "ending") {
        const scene = bundle.scenes[node.sceneRef];
        if (!scene) continue;
        for (const beat of scene.beats) {
          if (beat.type === "vn") {
            const bgPath = beat.bg
              ? getImageAssetPath(assets.backgrounds[beat.bg])
              : null;
            if (bgPath) paths.add(bgPath);
            for (const c of beat.characters ?? []) {
              const p = resolveCharacterExpressionPath(
                assets.characters[c.id],
                c.expression
              );
              if (p) paths.add(p);
            }
          } else if (beat.type === "cutscene") {
            if (beat.mode === "fullscreen_cg") {
              const p = getImageAssetPath(assets.cutscenes[beat.image]);
              if (p) paths.add(p);
            } else {
              for (const panel of beat.panels) {
                const p = getImageAssetPath(assets.cutscenes[panel.image]);
                if (p) paths.add(p);
              }
            }
          }
        }
      }
    }

    for (const relPath of paths) {
      const url = this.resolveUrl(relPath);
      if (this.loaded.has(url)) continue;
      this.loaded.add(url);
      const img = new Image();
      img.src = url;
    }
  }
}
