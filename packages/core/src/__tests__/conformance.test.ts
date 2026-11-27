import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createInitialState,
  migrateBundle,
  step,
  validateBundle,
  type EngineCommand
} from "../index.js";

interface ConformanceFixture {
  name: string;
  bundle: unknown;
  steps: Array<{
    command: EngineCommand;
    expect: {
      phase?: string;
      currentNodeId?: string;
      currentBeatIndex?: number;
      currentSubStepIndex?: number;
      stageBg?: string | null;
      stageBgm?: string | null;
      activeEndingCode?: string | null;
      activeSceneRefOverride?: string | null;
      gameOverCount?: number;
      unlockedFlowchart?: boolean;
      unlockedEndings?: string[];
      variables?: Record<string, number>;
      hasErrorCode?: string;
    };
  }>;
}

function runFixture(filename: string) {
  const fixturePath = path.resolve(__dirname, "../../../../conformance", filename);
  const fixture = JSON.parse(readFileSync(fixturePath, "utf-8")) as ConformanceFixture;
  const bundle = migrateBundle(fixture.bundle);

  const validation = validateBundle(bundle);
  expect(validation.errors).toEqual([]);
  expect(validation.valid).toBe(true);

  let state = createInitialState(bundle);
  for (const item of fixture.steps) {
    const res = step(bundle, state, item.command);
    state = res.state;
    const e = item.expect;

    if (e.phase !== undefined) expect(state.run.phase).toBe(e.phase);
    if (e.currentNodeId !== undefined) expect(state.run.currentNodeId).toBe(e.currentNodeId);
    if (e.currentBeatIndex !== undefined) expect(state.run.currentBeatIndex).toBe(e.currentBeatIndex);
    if (e.currentSubStepIndex !== undefined) {
      expect(state.run.currentSubStepIndex).toBe(e.currentSubStepIndex);
    }
    if (e.stageBg !== undefined) expect(state.run.stage.bg).toBe(e.stageBg);
    if (e.stageBgm !== undefined) expect(state.run.stage.bgm).toBe(e.stageBgm);
    if (e.activeEndingCode !== undefined) {
      expect(state.run.activeEndingCode).toBe(e.activeEndingCode);
    }
    if (e.activeSceneRefOverride !== undefined) {
      expect(state.run.activeSceneRefOverride).toBe(e.activeSceneRefOverride);
    }
    if (e.gameOverCount !== undefined) expect(state.meta.gameOverCount).toBe(e.gameOverCount);
    if (e.unlockedFlowchart !== undefined) {
      expect(state.meta.unlockedFlowchart).toBe(e.unlockedFlowchart);
    }
    if (e.unlockedEndings !== undefined) {
      expect(state.meta.unlockedEndings).toEqual(e.unlockedEndings);
    }
    if (e.variables !== undefined) {
      expect(state.run.variables).toEqual(e.variables);
    }
    if (e.hasErrorCode !== undefined) {
      expect(res.events.some((ev) => ev.type === "ERROR" && ev.code === e.hasErrorCode)).toBe(
        true
      );
    }
  }
}

describe("Engine-neutral JSON conformance suite", () => {
  it("passes v0.1-basic-flow.conformance.json 1:1 (backward compatibility)", () => {
    runFixture("v0.1-basic-flow.conformance.json");
  });

  it("passes v0.2-params-and-loops.conformance.json 1:1 (Godot 4 parity)", () => {
    runFixture("v0.2-params-and-loops.conformance.json");
  });
});
