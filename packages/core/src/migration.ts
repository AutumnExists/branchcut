import {
  SCHEMA_VERSION,
  StoryBundleSchema,
  type StoryBundle
} from "./types.js";
import { migrateChaptersIfNeeded } from "./chapters.js";

/**
 * Validates and migrates a raw JSON story bundle (v0.1.0 or v0.2.0) to current schemaVersion.
 * Preserves 100% backward compatibility with v0.1 files (including empty `variables: {}`).
 */
export function migrateBundle(raw: unknown): StoryBundle {
  const parsed = StoryBundleSchema.parse(raw);

  const normalizedScenes: StoryBundle["scenes"] = {};
  for (const [ref, scene] of Object.entries(parsed.scenes)) {
    normalizedScenes[ref] = {
      ...scene,
      schemaVersion: scene.schemaVersion ?? SCHEMA_VERSION
    };
  }

  return migrateChaptersIfNeeded({
    project: {
      ...parsed.project,
      schemaVersion: SCHEMA_VERSION
    },
    graph: {
      ...parsed.graph,
      schemaVersion: SCHEMA_VERSION
    },
    scenes: normalizedScenes,
    ...(parsed.locales ? { locales: parsed.locales } : {})
  });
}

/**
 * Deterministic pretty JSON serializer (2 spaces, trailing newline)
 * for clean, minimal Git diffs when editing story files.
 */
export function serializeDeterministicJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
