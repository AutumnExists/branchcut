// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { migrateBundle, type StoryBundle } from "@branchcut/core";
import {
  COPIED_FEEDBACK_MS,
  CopyButton,
  getAssetFileName
} from "../CopyButton.js";
import { Inspector } from "../Inspector.js";

function loadDemoBundle(): StoryBundle {
  const sampleDir = path.resolve(__dirname, "../../../../../samples/demo-escape");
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
  return migrateBundle({ project, graph, scenes });
}

function mockClipboard(writeTextImpl?: (text: string) => Promise<void>) {
  const writeText = vi.fn(writeTextImpl ?? (async () => {}));
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true
  });
  return writeText;
}

describe("getAssetFileName", () => {
  it("extracts basenames from relative paths and ignores synthetic/data URIs", () => {
    expect(getAssetFileName("assets/bg/hallway_smoke.svg")).toBe("hallway_smoke.svg");
    expect(getAssetFileName("assets/cg/pnl_01.webp?t=123")).toBe("pnl_01.webp");
    expect(getAssetFileName("assets\\char\\mina_panic.png")).toBe("mina_panic.png");
    expect(getAssetFileName("synth:alarm")).toBeNull();
    expect(getAssetFileName("data:image/png;base64,AAA")).toBeNull();
    expect(getAssetFileName("")).toBeNull();
    expect(getAssetFileName(null)).toBeNull();
    expect(getAssetFileName(undefined)).toBeNull();
  });
});

describe("CopyButton", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("copies via navigator.clipboard, shows copied feedback for 1.5s, and stops event propagation", async () => {
    const writeText = mockClipboard();
    const parentClick = vi.fn();
    const parentMouseDown = vi.fn();
    const parentPointerDown = vi.fn();

    render(
      <div
        onClick={parentClick}
        onMouseDown={parentMouseDown}
        onPointerDown={parentPointerDown}
      >
        <CopyButton text="scene_01_quake" label="노드 ID" />
      </div>
    );

    const btn = screen.getByRole("button", { name: "노드 ID 복사: scene_01_quake" });
    expect(btn.getAttribute("data-copied")).toBe("false");

    fireEvent.mouseDown(btn);
    fireEvent.pointerDown(btn);
    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith("scene_01_quake");
    expect(parentClick).not.toHaveBeenCalled();
    expect(parentMouseDown).not.toHaveBeenCalled();
    expect(parentPointerDown).not.toHaveBeenCalled();
    expect(btn.getAttribute("data-copied")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe("노드 ID 복사됨: scene_01_quake");

    act(() => {
      vi.advanceTimersByTime(COPIED_FEEDBACK_MS);
    });
    expect(btn.getAttribute("data-copied")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("노드 ID 복사: scene_01_quake");
  });

  it("falls back to textarea + execCommand when navigator.clipboard rejects", async () => {
    mockClipboard(async () => {
      throw new Error("NotAllowedError");
    });
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, "execCommand", {
      value: execCommand,
      configurable: true
    });

    render(<CopyButton text="bg_hallway_smoke" label="Background ID" english />);
    const btn = screen.getByRole("button", { name: "Copy Background ID: bg_hallway_smoke" });

    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });

    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(btn.getAttribute("data-copied")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe("Background ID copied: bg_hallway_smoke");
  });

  it("resets copied state when target text changes", async () => {
    mockClipboard();
    const { rerender } = render(<CopyButton text="node_a" label="노드 ID" />);
    const btn = screen.getByRole("button", { name: "노드 ID 복사: node_a" });

    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(btn.getAttribute("data-copied")).toBe("true");

    rerender(<CopyButton text="node_b" label="노드 ID" />);
    expect(btn.getAttribute("data-copied")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("노드 ID 복사: node_b");
  });
});

describe("Inspector copy icons", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("copies node ID, scene file, background ID/filename, and character ID/filename on a VN scene node", async () => {
    const writeText = mockClipboard();
    const bundle = loadDemoBundle();

    render(
      <Inspector
        bundle={bundle}
        selectedNodeId="scene_01_quake"
        resolveAssetUrl={(rel) => rel}
        onUpdateBundle={() => {}}
        onDeleteNode={() => {}}
        onOpenAssetLibrary={() => {}}
      />
    );

    const targets = [
      { name: "노드 ID 복사: scene_01_quake", expected: "scene_01_quake" },
      { name: "씬 파일 복사: scenes/intro_quake.json", expected: "scenes/intro_quake.json" },
      { name: "배경 ID 복사: bg_hallway_smoke", expected: "bg_hallway_smoke" },
      { name: /배경 파일명 복사: hallway_smoke\.svg/, expected: "hallway_smoke.svg" },
      { name: "캐릭터 ID 복사: mina:panic", expected: "mina:panic" },
      { name: /캐릭터 파일명 복사: mina_panic\.svg/, expected: "mina_panic.svg" }
    ];

    for (const target of targets) {
      const btn = screen.getByRole("button", { name: target.name });
      await act(async () => {
        fireEvent.click(btn);
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenLastCalledWith(target.expected);
      expect(btn.getAttribute("data-copied")).toBe("true");
    }
  });

  it("copies cutscene panel_sequence and fullscreen_cg IDs and filenames", async () => {
    const writeText = mockClipboard();
    const bundle = loadDemoBundle();

    render(
      <Inspector
        bundle={bundle}
        selectedNodeId="end_trap_elevator"
        resolveAssetUrl={(rel) => rel}
        onUpdateBundle={() => {}}
        onDeleteNode={() => {}}
        onOpenAssetLibrary={() => {}}
      />
    );

    const targets = [
      { name: "노드 ID 복사: end_trap_elevator", expected: "end_trap_elevator" },
      { name: "배경 ID 복사: bg_elevator_door", expected: "bg_elevator_door" },
      { name: /배경 파일명 복사: elevator_door\.svg/, expected: "elevator_door.svg" },
      { name: "컷신 패널 ID 복사: cg_fall_panel_1", expected: "cg_fall_panel_1" },
      { name: /컷신 패널 파일명 복사: fall_p1\.svg/, expected: "fall_p1.svg" },
      { name: "컷신 패널 ID 복사: cg_fall_panel_2", expected: "cg_fall_panel_2" },
      { name: /컷신 패널 파일명 복사: fall_p2\.svg/, expected: "fall_p2.svg" },
      { name: "컷신 CG ID 복사: cg_cable_snap", expected: "cg_cable_snap" },
      { name: /컷신 CG 파일명 복사: cable_snap\.svg/, expected: "cable_snap.svg" }
    ];

    for (const target of targets) {
      const btn = screen.getByRole("button", { name: target.name });
      await act(async () => {
        fireEvent.click(btn);
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenLastCalledWith(target.expected);
      expect(btn.getAttribute("data-copied")).toBe("true");
    }
  });

  it("copies branch Stage Snapshot computed assets, overrides, and audio beat assets", async () => {
    const writeText = mockClipboard();
    const base = loadDemoBundle();
    const bundle: StoryBundle = {
      ...base,
      project: {
        ...base.project,
        assets: {
          ...base.project.assets,
          audio: {
            ...base.project.assets.audio,
            bgm_file: { src: ["assets/audio/tension_loop.mp3"], label: "긴장 루프", kind: "bgm" },
            sfx_file: { src: ["assets/audio/door_slam.wav"], label: "문 닫힘", kind: "sfx" }
          }
        }
      },
      graph: {
        ...base.graph,
        nodes: base.graph.nodes.map((node) =>
          node.id === "branch_01_corridor" && node.type === "branch"
            ? {
                ...node,
                stageSnapshot: {
                  bg: "bg_elevator_door",
                  bgm: "bgm_file"
                }
              }
            : node
        )
      },
      scenes: {
        ...base.scenes,
        "scenes/intro_quake.json": {
          ...base.scenes["scenes/intro_quake.json"]!,
          beats: [
            ...base.scenes["scenes/intro_quake.json"]!.beats,
            { type: "audio", bgm: "bgm_file", sfx: "sfx_file" }
          ]
        }
      }
    };

    const { rerender } = render(
      <Inspector
        bundle={bundle}
        selectedNodeId="branch_01_corridor"
        resolveAssetUrl={(rel) => rel}
        onUpdateBundle={() => {}}
        onDeleteNode={() => {}}
        onOpenAssetLibrary={() => {}}
      />
    );

    const branchNodeBtn = screen.getByRole("button", { name: "노드 ID 복사: branch_01_corridor" });
    await act(async () => {
      fireEvent.click(branchNodeBtn);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenLastCalledWith("branch_01_corridor");

    // Stage snapshot override & computed background/BGM copy buttons exist
    const bgOverrideBtns = screen.getAllByRole("button", { name: "배경 ID 복사: bg_elevator_door" });
    expect(bgOverrideBtns.length).toBeGreaterThanOrEqual(1);
    const bgmFileBtns = screen.getAllByRole("button", { name: /BGM 파일명 복사: tension_loop\.mp3/ });
    expect(bgmFileBtns.length).toBeGreaterThanOrEqual(1);
    await act(async () => {
      fireEvent.click(bgmFileBtns[0]!);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenLastCalledWith("tension_loop.mp3");

    // Switch to scene with audio beat
    rerender(
      <Inspector
        bundle={bundle}
        selectedNodeId="scene_01_quake"
        resolveAssetUrl={(rel) => rel}
        onUpdateBundle={() => {}}
        onDeleteNode={() => {}}
        onOpenAssetLibrary={() => {}}
      />
    );

    const sfxIdBtn = screen.getByRole("button", { name: "SFX ID 복사: sfx_file" });
    const sfxFileBtn = screen.getByRole("button", { name: /SFX 파일명 복사: door_slam\.wav/ });
    await act(async () => {
      fireEvent.click(sfxIdBtn);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenLastCalledWith("sfx_file");
    await act(async () => {
      fireEvent.click(sfxFileBtn);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenLastCalledWith("door_slam.wav");
  });

  it("exposes English labels and read-only node ID copy button", async () => {
    const writeText = mockClipboard();
    const base = loadDemoBundle();
    const enBundle: StoryBundle = {
      ...base,
      project: { ...base.project, locale: "en-US" }
    };

    render(
      <Inspector
        bundle={enBundle}
        selectedNodeId="scene_01_quake"
        resolveAssetUrl={(rel) => rel}
        onUpdateBundle={() => {}}
        onDeleteNode={() => {}}
        onOpenAssetLibrary={() => {}}
        readOnly
      />
    );

    const btn = screen.getByRole("button", { name: "Copy Node ID: scene_01_quake" });
    await act(async () => {
      fireEvent.click(btn);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith("scene_01_quake");
  });
});
