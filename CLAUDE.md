# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

BranchCut is an engine-neutral graphic novel / branching story framework: a JSON data contract, a pure state-machine core, a React VN/cutscene player, a React Flow editor, and a clean-release exporter. The README is in English; docs and UI copy are in Korean (the editor also has an English UI toggle).

## Commands

npm workspaces monorepo (`packages/*`). Run from the repo root.

```bash
npm install
npm run build       # core -> player -> exporter (web runtime + lib) -> editor, in that order
npm run typecheck   # tsc --noEmit in every package
npm test            # vitest run in every package
npm run test:core   # core only
npm run dev         # editor dev server on http://localhost:5179
npm run export -- --list            # list projects/ and export targets
npm run export -- <game-id> --zip   # clean web build -> exports/<game-id>/web/
```

Single package / single test:

```bash
npm test --workspace=@branchcut/core
# run vitest from inside the package so its vitest.config.ts (e.g. player's jsdom setup) applies
cd packages/core && npx vitest run src/__tests__/validator.test.ts
cd packages/core && npx vitest run -t "test name substring"
```

There is no lint script. CI (`.github/workflows/deploy-manual.yml`) only deploys `docs/manual/` to GitHub Pages; it does not build or test.

## Build wiring that matters

- Packages consume each other through `dist/` (`main`/`types` point at `dist`). After changing `core` or `player`, rebuild them before typechecking/testing `exporter` or running the export CLI — otherwise those see stale types/code.
- Exception: the editor's `vite.config.ts` aliases `@branchcut/core` and `@branchcut/player` to their `src/`, so `npm run dev` picks up core/player source edits live.
- The exporter ships a prebuilt player runtime: `vite.config.runtime.ts` builds `packages/exporter/runtime-web/` (StandaloneApp wrapping `BranchCutPlayer`) into `packages/exporter/dist/web-runtime/runtime.js|css`, which `targets/web.ts` copies into every export. Player changes reach exported games only after `npm run build --workspace=@branchcut/exporter`.
- `npm run export` runs `node dist/cli.js` — it needs a prior build.
- TS is strict with `noUncheckedIndexedAccess`; ESM throughout, relative imports use `.js` extensions.

## Architecture

**Data contract (`packages/core`).** Zod schemas in `types.ts` are the source of truth (`SCHEMA_VERSION = "0.2.0"`); `schemas/*.schema.json` are the published JSON Schemas. A game is a *bundle*: `project.json` (meta, characters, assets, chapters, int parameters), `graph.json` (nodes `scene` / `branch` / `condition` / `ending` / `game_over` and edges), and `scenes/<id>.json` (timeline of beats: `vn`, `cutscene` incl. 2×2 `panel_sequence`, `audio`, `wait`; scenes may have a retry variant). Older bundles are upgraded by `migration.ts` (`migrateBundle`) and `chapters.ts` (`migrateChaptersIfNeeded` turns legacy `chapter` tags into chapter objects).

**Core is a pure, deterministic engine.** `engine.ts` is the state machine (step/choice/rewind), `variables.ts` the hidden int parameters and condition evaluation, `stage.ts` stage state, `flowchart.ts` the in-game branch map visibility (`???` masking), `storage.ts` a pluggable `SaveStorageAdapter`. Keep core free of DOM/React/Node APIs — the same JSON must play identically on the web runtime and the planned Godot 4 runtime. `conformance/*.conformance.json` are engine-neutral expected-trace fixtures run by `core/src/__tests__/conformance.test.ts`; behavior changes to the engine must keep them passing (or update them deliberately).

**Validation & tree-shaking.** `validator.ts` (8 validators, 17 diagnostic codes) is shared by the editor's validation panel and the exporter; `assets.ts` computes reachable scenes/assets so exports drop unused assets and orphan scenes.

**Player (`packages/player`).** `BranchCutPlayer` renders the core engine state (VN text, fullscreen CG, 4-panel cuts), `audio.ts` is a Web Audio engine (including procedural `synth:*` sound ids), `FlowchartModal` is the unlockable in-game branch map, plus a debug HUD used by editor preview. Asset URLs come through an `AssetUrlResolver` prop so editor, dev server and exports can resolve differently.

**Stage framing (framework rule).** BranchCut supports a 16:9 stage only (letterboxed to fit any screen). Characters render as a bust shot by default; `framing: "full"` in a character definition shows the whole sprite (small units). The presets live in core (`CHARACTER_FRAMING_PRESETS`) so every runtime, Godot included, frames identically; `scale`/`offsetY` only fine-tune on top, with `offsetY` in px of a 720px-tall stage. The player and the editor's Characters-tab mini stage share `characterTransform` (player `framing.ts`).

**Editor (`packages/editor`).** Four tabs: Chapter board (`ChapterBoard.tsx`, manual vs auto chapter links, drill-down to chapter detail), Game Flow (React Flow graph + scene timeline inspector, dagre auto-layout in `layout.ts`, preview), Characters, Assets. `App.tsx` owns the bundle state with undo via `useHistory.ts`. Persistence goes through `workspacePlugin.ts`, a Vite dev-server middleware serving a REST API under `/__branchcut/projects/...` that reads/writes `projects/<id>/` on disk; `src/workspaceApi.ts` is its client. So the editor's project management only works under `vite` dev/preview, not as a static build.

**Exporter (`packages/exporter`).** `projects.ts` manages the `projects/` workspace (list/create/copy, with `sanitizeProjectId` / `resolveSafeChildPath` guarding path traversal — keep using these for any filesystem path built from user input). `index.ts` `exportProject` validates, tree-shakes, then dispatches to a target in `targets/` (`web.ts` implemented; `godot4.ts` is the Stage 2 placeholder). `cli.ts` is the CLI.

## Repo layout rules

- `projects/` (real games) and `exports/` (build output) are gitignored — the public repo must not track game content. Public examples live in `samples/demo-escape/` and `docs/manual/example-project/`.
- Some games are their own nested git repos (e.g. `projects/toegeun-bulga/`, the private game 《퇴근 불가》, with its own `master`). Commit game changes there and framework changes here; never stage game files in this repo.
- Projects are isolated: no asset sharing between `projects/<id>/` folders. All authoring happens inside this repo; nothing here may reference files in an external output folder.
- Releases are fully standalone exports (web first; `file://` must work). Ship games only via `exportProject`, never by pointing at editor or `projects/` paths.
- After merging a branch, immediately remove the temporary worktree and the merged temp branch.

## New game project structure (owner decisions)

- Author for the 16:9 stage only (see "Stage framing"). Draw backgrounds and CG for 16:9. Portrait phones are not supported; mobile means landscape.
- Characters: one standing sprite canvas per expression, `default` required. People and humanoid robots use the default `bust` framing with `scale` 1 / `offsetY` 0. Small units, animals and machines get `framing: "full"`. Calibrate in the editor Characters tab: its 16:9 mini stage uses the player's own `characterTransform`.
- Game text is localized by BranchCut itself (planned text-ID i18n), never by browser machine translation: the player root is `translate="no"`. Removing it brings back the KO/EN flicker the typewriter effect causes under page translation.
- After changing `core` types, restart `npm run dev`. The dev server's `workspacePlugin` middleware keeps the old core in memory and its zod parse strips unknown keys, so saving from a stale editor silently drops new fields (this happened with `framing`).
- `.claude/launch.json` defines `editor` (dev server, :5179) and `export-web` (static server for `exports/toegeun-bulga/web`, :5180) for browser checks. Check mobile layout on an export at 844×390 (landscape phone), not in the editor preview, whose debug HUD crowds small screens.

## Planned direction (owner decisions, not yet implemented)

- i18n: Korean first, then English. Keep game logic/config JSON as is; move only displayed text (dialogue, narration, etc.) into a per-language table keyed by stable IDs, switchable at runtime from the player settings without a separate download.
- Stage 2 native runtime: Godot 4 consuming the same JSON. Keep `conformance/` and the core's engine neutrality in mind for any engine change.
- `docs/architecture-export-and-projects.md` and `docs/01_architecture_review_and_plan.md` hold design rationale; `docs/manual/` is the public user manual (Pages-deployed).
