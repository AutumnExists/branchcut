# BranchCut

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

BranchCut is an open-source framework for making graphic novels and branching story games. Draw the story as a flowchart in a visual editor, play it instantly, and export a standalone web game that runs anywhere, even by double-clicking `index.html`.

Stories are plain JSON, so your game is not tied to one engine or renderer.

![The BranchCut editor showing a story flowchart with scene, branch, condition, and ending nodes](docs/manual/screenshots/04-game-flow-overview.png)

## Features

- **Visual story editor.** Plan chapters on a board, then connect scenes, choices, conditions, and endings in a flowchart. Preview from the start or from any node.
- **Visual novel and comic scenes.** Mix dialogue, character sprites, fullscreen art, four-panel comic cuts, music, and sound effects on one timeline.
- **Hidden parameters.** Track integers such as trust or courage, and use them to unlock choices and route the story.
- **Retry scenes.** Show a different version of a scene when the player returns from a game over.
- **In-game branch map.** After the first ending, players can open the flowchart, jump back to places they have visited, and see `???` where they have not.
- **Multiple languages.** Keep translations in one table per language. Players switch language in the game's settings.
- **Story validation.** Catch broken links, unreachable nodes, dead ends, and infinite loops before you ship.
- **Clean exports.** Ship only the scenes and assets the story can reach.

| Choices in the player | In-game branch map |
| --- | --- |
| ![A choice prompt with three options in the player](docs/manual/screenshots/12-player-gameplay.png) | ![The in-game branch map with unexplored nodes masked](docs/manual/screenshots/13-player-branchmap.png) |

## Quick start

You need [Node.js](https://nodejs.org/) 18, 20, or 22 and later, with npm.

```bash
git clone https://github.com/AutumnExists/branchcut.git
cd branchcut
npm install
npm run build
npm run dev
```

Open <http://localhost:5179>. With no projects of your own yet, the editor loads a built-in three-minute sample. To switch the editor to English, use the language menu at the top right.

### Try the tutorial project

Copy the finished example, *Midnight Elevator*, into your workspace and reload the editor:

```bash
mkdir -p projects
cp -r docs/manual/example-project projects/midnight-elevator
```

## Export a game

Click **Export Game** in the editor, or use the command line:

```bash
npm run export -- --list                    # list projects and export targets
npm run export -- midnight-elevator --zip   # write exports/midnight-elevator/web/ and a .zip
```

The result is a static site with no server code. Upload it to itch.io or any static host, or open `index.html` from disk. Validation errors block the export unless you pass `--allow-errors`.

| Target | Status |
| --- | --- |
| Web | Available |
| Godot 4 (desktop, mobile, console) | Planned |

## How a story is stored

Each game is a self-contained folder in `projects/`:

```text
projects/my-game/
├── project.json    # title, characters, assets, parameters
├── graph.json      # chapters, nodes, and connections
├── scenes/         # one timeline per scene
├── locales/        # optional translations, such as en-US.json
└── assets/         # images and audio
```

A scene is a list of *beats*: `vn`, `cutscene`, `audio`, or `wait`.

```json
{
  "schemaVersion": "0.2.0",
  "id": "intro",
  "beats": [
    {
      "type": "vn",
      "bg": "bg_elevator_dark",
      "speaker": "Yujin",
      "speakerCharacterId": "yujin",
      "characters": [{ "id": "yujin", "expression": "default", "slot": "center" }],
      "text": "Why did we stop on the 13th floor?"
    }
  ]
}
```

The JSON Schemas are in [`packages/core/schemas/`](packages/core/schemas/). Git ignores `projects/` and `exports/`, so your games stay out of this repository. Back them up yourself, for example in a separate Git repository.

## Packages

| Package | Purpose |
| --- | --- |
| [`@branchcut/core`](packages/core) | Schemas, story engine, validation, and save data. No DOM, React, or Node.js dependencies. |
| [`@branchcut/player`](packages/player) | React player with audio, language settings, and the branch map. |
| [`@branchcut/editor`](packages/editor) | Visual editor, built with React Flow and Vite. |
| [`@branchcut/exporter`](packages/exporter) | Project management, export library, and command-line tool. |

The fixtures in [`conformance/`](conformance/) define the engine's expected behavior, so that future runtimes can play the same story identically.

## Project status

BranchCut is at an early stage, and the data format (currently `0.2.0`) may change. Know these limits before you start:

- The stage is 16:9 only. On phones, games play in landscape.
- The editor saves projects through its local Vite server, so it cannot be hosted as a static site.
- The manual, screenshots, and bundled stories are in Korean, as are some editor dialogs.

## Documentation

These documents are in Korean. Translations are welcome.

- [User manual](docs/manual/MANUAL.md): a guided tutorial, editor reference, and validation fixes
- [Interactive manual](docs/manual/index.html): clone the repository and open this file in a browser
- [Video walkthrough](docs/manual/branchcut-guide-video.webm)
- [Projects and export architecture](docs/architecture-export-and-projects.md)
- [Architecture review and design notes](docs/01_architecture_review_and_plan.md)

## Contributing

Bug reports, ideas, and pull requests are welcome. Please [open an issue](https://github.com/AutumnExists/branchcut/issues) before starting a large change.

Before you submit a pull request, run:

```bash
npm run build
npm run typecheck
npm test
```

- Rebuild after changing `core` or `player`. The exporter uses their compiled output.
- Keep `core` free of DOM, React, and Node.js APIs.
- If you change engine behavior, keep the conformance tests passing, or explain in the pull request why a fixture must change.
- Do not commit game content. Public examples belong in `samples/` or `docs/manual/example-project/`.

## License

[MIT](LICENSE)
