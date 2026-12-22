import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  MemoryStorageAdapter,
  addLocaleToBundle,
  getLocaleCoverage,
  migrateBundle,
  textKeys,
  type StoryBundle
} from "@branchcut/core";
import { BranchCutGame } from "../BranchCutGame.js";
import { BranchCutPlayer } from "../BranchCutPlayer.js";

function makeBilingualBundle(): StoryBundle {
  const base = migrateBundle({
    project: {
      schemaVersion: "0.2.0",
      id: "bilingual-test",
      title: "야간 탈출",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: {
        backgrounds: {},
        characters: {
          park: {
            name: "박 대리",
            expressions: { default: "assets/char/park.png" }
          }
        },
        cutscenes: {},
        audio: {}
      },
      variables: {}
    },
    graph: {
      schemaVersion: "0.2.0",
      startNodeId: "s1",
      chapters: [{ id: "ch_01", title: "1장", position: { x: 0, y: 0 } }],
      nodes: [
        {
          id: "s1",
          type: "scene",
          title: "시작 장면",
          chapterId: "ch_01",
          sceneRef: "scenes/s1.json",
          nextNodeId: "b1"
        },
        {
          id: "b1",
          type: "branch",
          title: "첫 분기",
          chapterId: "ch_01",
          prompt: "어디로 갈까?",
          choices: [{ id: "c1", text: "비상구", targetNodeId: "e1" }]
        },
        {
          id: "e1",
          type: "ending",
          title: "탈출 완료",
          chapterId: "ch_01",
          endingType: "ending",
          endingCode: "END_01",
          sceneRef: "scenes/e1.json"
        }
      ]
    },
    scenes: {
      "scenes/s1.json": {
        schemaVersion: "0.2.0",
        id: "s1",
        beats: [
          {
            type: "vn",
            speaker: "박 대리",
            speakerCharacterId: "park",
            text: "첫 번째 대사입니다."
          },
          {
            type: "vn",
            speaker: "박 대리",
            speakerCharacterId: "park",
            text: "두 번째 대사입니다."
          }
        ]
      },
      "scenes/e1.json": {
        schemaVersion: "0.2.0",
        id: "e1",
        beats: [{ type: "vn", speaker: null, text: "끝!" }]
      }
    }
  });

  return addLocaleToBundle(base, "en-US", {
    [textKeys.projectTitle()]: "Night Escape",
    [textKeys.characterName("park")]: "Sam Park",
    [textKeys.chapterTitle("ch_01")]: "Chapter 1",
    [textKeys.nodeTitle("s1")]: "Opening Scene",
    [textKeys.nodeTitle("b1")]: "First Branch",
    [textKeys.branchPrompt("b1")]: "Where should we go?",
    [textKeys.choiceText("b1", "c1")]: "Emergency Exit",
    [textKeys.nodeTitle("e1")]: "Escaped",
    "scene.s1.b0.text": "First line of dialogue.",
    "scene.s1.b1.text": "Second line of dialogue.",
    "scene.e1.b0.text": "The end!"
  });
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("player multi-language switching", () => {
  it("hides Settings for single-locale bundles by default and respects titleScreen.showSettings", () => {
    const single = migrateBundle({
      ...makeBilingualBundle(),
      locales: undefined
    });
    const storage = new MemoryStorageAdapter();
    const { rerender } = render(<BranchCutGame bundle={single} storage={storage} instantText />);
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();

    const forcedOn = {
      ...single,
      project: { ...single.project, titleScreen: { showSettings: true } }
    };
    rerender(<BranchCutGame bundle={forcedOn} storage={storage} instantText />);
    expect(screen.getByRole("button", { name: "Settings" })).toBeEnabled();

    const bilingualHidden = {
      ...makeBilingualBundle(),
      project: { ...makeBilingualBundle().project, titleScreen: { showSettings: false } }
    };
    rerender(<BranchCutGame bundle={bilingualHidden} storage={storage} instantText />);
    expect(screen.queryByRole("button", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("opens Settings on title screen, switches language, and propagates into player", () => {
    const bundle = makeBilingualBundle();
    const storage = new MemoryStorageAdapter();
    render(<BranchCutGame bundle={bundle} storage={storage} instantText />);

    expect(screen.getByRole("heading", { name: "야간 탈출" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    const dialog = screen.getByRole("dialog", { name: "설정" });
    const select = within(dialog).getByRole("combobox", { name: "언어 선택" });
    fireEvent.change(select, { target: { value: "en-US" } });

    expect(screen.getByRole("heading", { name: "Night Escape" })).toBeInTheDocument();
    expect(within(screen.getByRole("dialog", { name: "Settings" })).getByRole("combobox", { name: "Language" })).toHaveValue("en-US");
    fireEvent.click(within(screen.getByRole("dialog", { name: "Settings" })).getByText("Close"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "New Game" }));
    expect(screen.getByText("Night Escape")).toBeInTheDocument();
    expect(screen.getByText("Sam Park")).toBeInTheDocument();
    expect(screen.getByText("First line of dialogue.")).toBeInTheDocument();
  });

  it("boots in project.defaultLocale when no saved language preference exists", () => {
    const bundle = makeBilingualBundle();
    bundle.project.defaultLocale = "en-US";
    const storage = new MemoryStorageAdapter();
    render(<BranchCutGame bundle={bundle} storage={storage} instantText />);

    expect(screen.getByRole("heading", { name: "Night Escape" })).toBeInTheDocument();
  });

  it("switches language mid-play without resetting beat index, branch choices, or flowchart", () => {
    const bundle = makeBilingualBundle();
    const storage = new MemoryStorageAdapter();
    render(
      <BranchCutPlayer
        bundle={bundle}
        storage={storage}
        instantText
        ignoreUnlockGate
      />
    );

    // Advance to beat 1 in Korean
    const stage = document.querySelector(".bc-stage")!;
    fireEvent.click(stage);
    expect(screen.getByText("두 번째 대사입니다.")).toBeInTheDocument();
    expect(screen.getByText("박 대리")).toBeInTheDocument();

    // Switch to English mid-scene -> stays on beat 1!
    fireEvent.change(screen.getByRole("combobox", { name: "언어 선택" }), {
      target: { value: "en-US" }
    });
    expect(screen.getByText("Second line of dialogue.")).toBeInTheDocument();
    expect(screen.getByText("Sam Park")).toBeInTheDocument();
    expect(screen.getByText("Night Escape")).toBeInTheDocument();
    expect(screen.getByText("Chapter 1")).toBeInTheDocument();

    // Advance to branch -> localized prompt & choice
    fireEvent.click(stage);
    expect(screen.getByText("Where should we go?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Emergency Exit/ })).toBeInTheDocument();

    // Open Flowchart -> localized node titles
    fireEvent.click(screen.getByRole("button", { name: "Branch Map" }));
    const dialog = screen.getByRole("dialog", { name: "Branch Map" });
    expect(within(dialog).getByText("First Branch")).toBeInTheDocument();
  });
});

const HAS_HANGUL = /[\uAC00-\uD7A3]/;

function getPlayScreenTextWithoutLocaleSelect(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  // Language <select> <option>s intentionally list native language names ("한국어", "English").
  clone.querySelectorAll("select option").forEach((el) => el.remove());
  return clone.textContent ?? "";
}

function expectNoHangulOnPlayScreen(container: HTMLElement): void {
  expect(getPlayScreenTextWithoutLocaleSelect(container)).not.toMatch(HAS_HANGUL);
}

function makeFullBilingualBundle(): StoryBundle {
  const base = migrateBundle({
    project: {
      schemaVersion: "0.2.0",
      id: "full-bilingual-test",
      title: "야간 탈출",
      locale: "ko-KR",
      rewind: { allowGameOverRetry: true, unlockFlowchartOnFirstEnding: true },
      assets: {
        backgrounds: {},
        characters: {
          park: {
            name: "박 대리",
            expressions: { default: "assets/char/park.png" }
          }
        },
        cutscenes: {
          cg_door: "assets/cg/door.png"
        },
        audio: {}
      },
      variables: {
        has_key: { type: "int", label: "Key", default: 0 }
      }
    },
    graph: {
      schemaVersion: "0.2.0",
      startNodeId: "s1",
      chapters: [{ id: "ch_01", title: "1장", position: { x: 0, y: 0 } }],
      nodes: [
        {
          id: "s1",
          type: "scene",
          title: "시작 장면",
          chapterId: "ch_01",
          sceneRef: "scenes/s1.json",
          nextNodeId: "b1"
        },
        {
          id: "b1",
          type: "branch",
          title: "첫 분기",
          chapterId: "ch_01",
          prompt: "어디로 갈까?",
          choices: [
            { id: "c_story", text: "비상구", targetNodeId: "e1" },
            { id: "c_trap", text: "지하실", targetNodeId: "go1" },
            {
              id: "c_locked",
              text: "비밀 문",
              targetNodeId: "e1",
              conditions: [{ variableId: "has_key", op: "==", value: 1 }],
              whenLocked: "show_locked",
              lockedHint: "열쇠가 필요합니다"
            }
          ]
        },
        {
          id: "go1",
          type: "ending",
          title: "함정 발동",
          chapterId: "ch_01",
          endingType: "game_over",
          endingCode: "GO_01",
          sceneRef: "scenes/go1.json",
          onRetryFromGameOver: { sceneRef: "scenes/retry1.json", playMode: "once" }
        },
        {
          id: "e1",
          type: "ending",
          title: "탈출 완료",
          chapterId: "ch_01",
          endingType: "ending",
          endingCode: "END_01",
          sceneRef: "scenes/e1.json"
        }
      ]
    },
    scenes: {
      "scenes/s1.json": {
        schemaVersion: "0.2.0",
        id: "s1",
        beats: [
          {
            type: "vn",
            speaker: "박 대리",
            speakerCharacterId: "park",
            text: "첫 번째 대사입니다."
          },
          {
            type: "vn",
            speaker: "수상한 목소리",
            speakerCharacterId: "park",
            text: "두 번째 대사입니다."
          },
          {
            type: "cutscene",
            mode: "fullscreen_cg",
            image: "cg_door",
            transition: "fade",
            caption: "굳게 닫힌 철문"
          },
          {
            type: "cutscene",
            mode: "panel_sequence",
            transition: "fade",
            panels: [
              { image: "cg_door", layout: "top", caption: "첫 번째 컷" },
              { image: "cg_door", layout: "bottom", caption: "두 번째 컷" }
            ]
          }
        ]
      },
      "scenes/go1.json": {
        schemaVersion: "0.2.0",
        id: "go1",
        beats: [{ type: "vn", speaker: null, text: "함정에 걸렸다." }]
      },
      "scenes/retry1.json": {
        schemaVersion: "0.2.0",
        id: "retry1",
        beats: [{ type: "vn", speaker: null, text: "다시 분기점으로 돌아왔다." }]
      },
      "scenes/e1.json": {
        schemaVersion: "0.2.0",
        id: "e1",
        beats: [{ type: "vn", speaker: null, text: "무사히 탈출했다!" }]
      }
    }
  });

  const bundle = addLocaleToBundle(base, "en-US", {
    [textKeys.projectTitle()]: "Night Escape",
    [textKeys.characterName("park")]: "Sam Park",
    [textKeys.chapterTitle("ch_01")]: "Chapter 1",
    [textKeys.nodeTitle("s1")]: "Opening Scene",
    [textKeys.nodeTitle("b1")]: "First Branch",
    [textKeys.branchPrompt("b1")]: "Where should we go?",
    [textKeys.choiceText("b1", "c_story")]: "Emergency Exit",
    [textKeys.choiceText("b1", "c_trap")]: "Basement",
    [textKeys.choiceText("b1", "c_locked")]: "Secret Door",
    [textKeys.choiceLockedHint("b1", "c_locked")]: "Key required",
    [textKeys.nodeTitle("go1")]: "Trap Triggered",
    [textKeys.nodeTitle("e1")]: "Escaped",
    "scene.s1.b0.text": "First line of dialogue.",
    "scene.s1.b1.speaker": "Strange Voice",
    "scene.s1.b1.text": "Second line of dialogue.",
    "scene.s1.b2.caption": "Locked iron door",
    "scene.s1.b3.panel.0.caption": "First panel",
    "scene.s1.b3.panel.1.caption": "Second panel",
    "scene.go1.b0.text": "Fell into a trap.",
    "scene.retry1.b0.text": "Back at the branch again.",
    "scene.e1.b0.text": "Escaped safely!"
  });

  const cov = getLocaleCoverage(bundle, "en-US");
  expect(cov.translated).toBe(cov.total);
  return bundle;
}

describe("play screen language consistency (no mixed languages)", () => {
  it("keeps zero Korean text on the play screen throughout a full en-US playthrough", () => {
    const bundle = makeFullBilingualBundle();
    const storage = new MemoryStorageAdapter();
    const { container } = render(
      <BranchCutPlayer bundle={bundle} storage={storage} locale="en-US" instantText />
    );

    const stage = container.querySelector(".bc-stage")!;

    // Beat 0: linked character speaker + dialogue
    expect(screen.getByText("Sam Park")).toBeInTheDocument();
    expect(screen.getByText("First line of dialogue.")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Beat 1: custom speaker override + dialogue
    fireEvent.click(stage);
    expect(screen.getByText("Strange Voice")).toBeInTheDocument();
    expect(screen.getByText("Second line of dialogue.")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Beat 2: fullscreen_cg caption
    fireEvent.click(stage);
    expect(screen.getByText("Locked iron door")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Beat 3: panel_sequence panels 0 & 1
    fireEvent.click(stage);
    expect(screen.getByText("First panel")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    fireEvent.click(stage);
    expect(screen.getByText("Second panel")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Branch choice overlay: prompt, unlocked choices, locked choice + hint
    fireEvent.click(stage);
    expect(screen.getByText("Where should we go?")).toBeInTheDocument();
    expect(screen.getByText("Key required")).toBeInTheDocument();
    expect(screen.getByText("Locked")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Take trap -> Game Over scene -> Game Over overlay
    fireEvent.click(screen.getByRole("button", { name: /Basement/ }));
    expect(screen.getByText("Fell into a trap.")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    fireEvent.click(stage);
    expect(screen.getByRole("heading", { name: "Trap Triggered" })).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Retry Last Branch -> retry cutscene badge + retry scene -> back to branch
    fireEvent.click(screen.getByRole("button", { name: /Return to Last Branch/ }));
    expect(screen.getByText("Back at the branch again.")).toBeInTheDocument();
    expect(screen.getByText("↺ Retry Cutscene")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    fireEvent.click(stage);
    expect(screen.getByText("Where should we go?")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Take story ending -> Story Ending scene -> Story Ending overlay + unlock banner
    fireEvent.click(screen.getByRole("button", { name: /Emergency Exit/ }));
    expect(screen.getByText("Escaped safely!")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    fireEvent.click(stage);
    expect(screen.getByRole("heading", { name: "Escaped" })).toBeInTheDocument();
    expect(screen.getByText("Branch Map (Flowchart) unlocked!")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Open Branch Map modal
    fireEvent.click(screen.getByRole("button", { name: /Open Branch Map/ }));
    const dialog = screen.getByRole("dialog", { name: "Branch Map" });
    expect(within(dialog).getByText("First Branch")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);
  });

  it("switches mid-screen across cutscenes, branch hints, and Story Ending unlock banner without mixing languages", () => {
    const bundle = makeFullBilingualBundle();
    const storage = new MemoryStorageAdapter();
    const { container } = render(
      <BranchCutPlayer bundle={bundle} storage={storage} instantText />
    );

    const stage = container.querySelector(".bc-stage")!;

    // Advance in Korean to fullscreen_cg (beat 2)
    fireEvent.click(stage);
    fireEvent.click(stage);
    expect(screen.getByText("굳게 닫힌 철문")).toBeInTheDocument();

    // Switch to English mid-cutscene
    fireEvent.change(screen.getByRole("combobox", { name: "언어 선택" }), {
      target: { value: "en-US" }
    });
    expect(screen.getByText("Locked iron door")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Advance to panel_sequence (beat 3) and toggle KO -> EN
    fireEvent.click(stage);
    expect(screen.getByText("First panel")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
      target: { value: "ko-KR" }
    });
    expect(screen.getByText("첫 번째 컷")).toBeInTheDocument();
    expect(screen.queryByText("First panel")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("combobox", { name: "언어 선택" }), {
      target: { value: "en-US" }
    });
    expect(screen.getByText("First panel")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Advance to branch and verify lockedHint in English, then switch to Korean
    fireEvent.click(stage);
    fireEvent.click(stage);
    expect(screen.getByText("Key required")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
      target: { value: "ko-KR" }
    });
    expect(screen.getByText("열쇠가 필요합니다")).toBeInTheDocument();
    expect(screen.queryByText("Key required")).not.toBeInTheDocument();

    // Unlock first ending in Korean -> Story Ending overlay shows Korean unlock banner
    fireEvent.click(screen.getByRole("button", { name: /비상구/ }));
    fireEvent.click(stage);
    expect(screen.getByRole("heading", { name: "탈출 완료" })).toBeInTheDocument();
    expect(screen.getByText("분기 지도(Flowchart)가 해금되었습니다!")).toBeInTheDocument();

    // Switch to English on Story Ending overlay -> unlock banner must also translate (no Hangul!)
    fireEvent.change(screen.getByRole("combobox", { name: "언어 선택" }), {
      target: { value: "en-US" }
    });
    expect(screen.getByRole("heading", { name: "Escaped" })).toBeInTheDocument();
    expect(screen.getByText("Branch Map (Flowchart) unlocked!")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(container);

    // Switch back to Korean -> English story & banner strings are gone
    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
      target: { value: "ko-KR" }
    });
    expect(screen.getByRole("heading", { name: "탈출 완료" })).toBeInTheDocument();
    expect(screen.getByText("분기 지도(Flowchart)가 해금되었습니다!")).toBeInTheDocument();
    expect(screen.queryByText("Night Escape")).not.toBeInTheDocument();
    expect(screen.queryByText("Escaped")).not.toBeInTheDocument();
    expect(screen.queryByText("Branch Map (Flowchart) unlocked!")).not.toBeInTheDocument();
  });

  it("persists the selected language in localStorage across remounts", () => {
    const bundle = makeFullBilingualBundle();
    const storage = new MemoryStorageAdapter();

    const first = render(<BranchCutPlayer bundle={bundle} storage={storage} instantText />);
    fireEvent.change(screen.getByRole("combobox", { name: "언어 선택" }), {
      target: { value: "en-US" }
    });
    expect(screen.getByText("First line of dialogue.")).toBeInTheDocument();
    first.unmount();

    const second = render(<BranchCutPlayer bundle={bundle} storage={storage} instantText />);
    expect(screen.getByText("First line of dialogue.")).toBeInTheDocument();
    expect(screen.getByText("Sam Park")).toBeInTheDocument();
    expectNoHangulOnPlayScreen(second.container);
  });
});
