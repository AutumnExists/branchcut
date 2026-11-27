import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { migrateBundle, validateBundle } from "../index.js";

describe("samples/demo-escape validation", () => {
  it("loads, migrates, and passes 8-rule static validation with 0 errors and 0 warnings", () => {
    const sampleDir = path.resolve(__dirname, "../../../../samples/demo-escape");
    const project = JSON.parse(readFileSync(path.join(sampleDir, "project.json"), "utf-8"));
    const graph = JSON.parse(readFileSync(path.join(sampleDir, "graph.json"), "utf-8"));
    const scenesDir = path.join(sampleDir, "scenes");
    const scenes: Record<string, unknown> = {};
    for (const file of readdirSync(scenesDir)) {
      if (file.endsWith(".json")) {
        scenes[`scenes/${file}`] = JSON.parse(
          readFileSync(path.join(scenesDir, file), "utf-8")
        );
      }
    }

    const bundle = migrateBundle({ project, graph, scenes });
    const res = validateBundle(bundle);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.valid).toBe(true);
  });
});
