import {
  SCHEMA_VERSION,
  StoryBundleSchema,
  type StoryBundle
} from "./types.js";

/**
 * Validates and migrates a raw JSON story bundle to the current schema version.
 * In v0.1, supports "0.1.0" and normalizes optional fields (such as scene.schemaVersion).
 * Future v0.2+ migrations plug cleanly into the version switch below without breaking v0.1 files.
 */
export function migrateBundle(raw: unknown): StoryBundle {
  const parsed = StoryBundleSchema.parse(raw);

  const normalizedScenes: StoryBundle["scenes"] = {};
  for (const [ref, scene] of Object.entries(parsed.scenes)) {
    normalizedScenes[ref] = {
      ...scene,
      schemaVersion: scene.schemaVersion ?? parsed.project.schemaVersion ?? SCHEMA_VERSION
    };
  }

  return {
    project: {
      ...parsed.project,
      schemaVersion: SCHEMA_VERSION
    },
    graph: {
      ...parsed.graph,
      schemaVersion: SCHEMA_VERSION
    },
    scenes: normalizedScenes
  };
}

/**
 * Deterministic pretty JSON serializer (2 spaces, trailing newline)
 * for clean, minimal Git diffs when editing story files.
 */
export function serializeDeterministicJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}
