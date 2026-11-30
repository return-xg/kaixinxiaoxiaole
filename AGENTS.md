# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Overview
- Card-stacking collection game built with Cocos Creator 3.8.6 and TypeScript (gameplay like 《羊了个羊》/《抓鸭啦》).
- **Current gameplay is final and user-confirmed**: one-dimensional `CardModel[]` (no grid), three-row cluster stacking layout, tap unblocked cards into a 7-slot tray, elimination only when 3 same-type cards are **consecutive adjacent** in the tray. Do NOT reintroduce match-3 or drag-merge code — both were fully removed on purpose.
- Source code lives under `assets/Script/`.
- Scenes: `assets/Scene/Login.scene`, `assets/Scene/Level.scene`, `assets/Scene/Game.scene`.
- Level flow: `LoginController` preloads Level scene -> `LevelSelectController` -> `GameController` (level id via `LevelSession`).
- Architecture rule: Model (`CardGameModel`) only emits events; View/Controller listen and drive animations. Models never touch UI nodes.
- Detailed design doc: `PROJECT_DOC.md`.

## Tooling Status
- This repo does not use npm/yarn scripts for build or lint.
- Builds, previews, and most testing happen inside the Cocos Creator editor.
- Node modules are present for Creator tooling, but no CLI tasks are defined.

## Build / Run / Test Commands

### Open & Run (Primary Workflow)
- Open project in Cocos Creator 3.8.6.
- Use the editor menu: `Project -> Build` for platform builds.
- Use the editor toolbar: `Preview/Run` for local playtesting (port 7456).

### Type Check (run after every code change)
- Do NOT run editor builds from CLI. Use a standalone tsc for type checking, working directory `d:\mini-app\kaixinxiaoxiaole`:
  `& "$env:TEMP\tscheck\node_modules\.bin\tsc.cmd" --ignoreConfig --noEmit --target ES2015 --module commonjs --strict false --skipLibCheck --experimentalDecorators --outDir "$env:TEMP\tscheck\out" "temp/declarations/cc.d.ts" "assets/Script/Model/CardModel.ts" "assets/Script/Model/CardGameModel.ts" "assets/Script/Model/ConstValue.ts" "assets/Script/Model/Level/LevelConfig.ts" "assets/Script/Utils/AudioUtils.ts" "assets/Script/Utils/ThemeManager.ts" "assets/Script/View/CardView.ts" "assets/Script/View/GridView.ts" "assets/Script/Controller/GameController.ts" "assets/Script/Controller/LevelSelectController.ts" "assets/Script/Controller/LoginController.ts"`
- If `$env:TEMP\tscheck` lacks typescript: `npm install --no-save --prefix "$env:TEMP\tscheck" typescript`.
- When adding new script files, append them to this command's file list.

### Editor Pitfalls (learned the hard way)
- The editor does NOT recompile scripts when unfocused. After editing TS, click the editor window so it regains focus and recompiles; otherwise preview runs stale code (symptom: changes "don't take effect").
- The editor can overwrite on-disk scene edits with its in-memory stale scene. If prompted "scene has been modified, reload?", always reload — never save the stale state. Runtime fallbacks for this live in `GridView.onLoad` (removes legacy `cc.Mask`/`cc.Graphics`, repositions Grid).
- Never leave a `cc.Mask` on the Grid node (it clips everything into a 630x630 block).
- Theme jpg `.meta` files must have `userData.type: "sprite-frame"`; otherwise `resources.load('.../spriteFrame')` fails with "Bundle resources doesn't contain".
- ThemeManager load paths must include the `/spriteFrame` suffix.
- For UI verification, use a browser mobile portrait viewport (e.g. 390x844) against the preview URL with a cache-busting `?t=` param.

## Cocos Creator / TypeScript Notes
- Creator version: 3.8.6 (match the project version to avoid asset serialization issues).
- TypeScript is strict (`tsconfig.json` enables strict + noImplicitAny).
- Engine APIs are imported from `cc`.

## Copilot / Cursor Rules

### Copilot Instructions (`.copilot-instructions.md`)
- OpenEmoji assets in `openemoji/` are named by Unicode code point (e.g. `1F3C6.png`).
- When copying OpenEmoji assets into `assets/resources/`, rename them to descriptive names.
- Examples: `1F31F.png` -> `star.png`, `1F3C6.png` -> `trophy.png`.
- Cocos 3.x project, TypeScript with strict type checking, use `cc` module imports.

### Cursor Rules
- No `.cursor/rules/` or `.cursorrules` found in this repo.

## Code Style Guidelines

### Imports
- Use ES module imports, keep engine imports from `cc` grouped at the top.
- Prefer named imports from `cc` rather than default imports.
- Use type-only imports when possible.
- Use relative paths for local modules (`../Model/CardGameModel`).

### Formatting
- Indent with 2 spaces in most model classes (e.g. `CardGameModel.ts`).
- Some controllers use 4 spaces; follow the local file style when editing.
- Keep lines readable; prefer early returns to reduce nesting.
- Use single quotes for strings (observed across TS files).

### Types
- Enable strict types; avoid `any` unless unavoidable.
- Use union types for nullable values (`AudioSource | null`).
- Prefer explicit return types on public methods.
- Use `type` or `interface` to model data contracts (e.g. `LevelConfigData`).

### Naming
- Classes are PascalCase: `GameController`, `LevelSelectController`.
- Methods are camelCase: `initLevel`, `updateHud`.
- Properties are camelCase; booleans use `isX` or `hasX`.
- Constants live in `assets/Script/Model/ConstValue.ts` and are UPPER_SNAKE_CASE.

### Error Handling & Logging
- Prefer guard clauses for null checks (`if (!this.grid) return`).
- Use `console.error` for fatal failures; `console.warn` for soft failures.
- If async work can fail, wrap in `try/catch` and log the error.

### Component Patterns
- Use `@ccclass` and `@property` decorators for Cocos components.
- Add components via `node.addComponent` when dynamic creation is required.
- For UI initialization, check `Node` validity and scene availability before use.
- Use `scheduleOnce`/`schedule` for animation timing; avoid `setTimeout`.

### Scene & Resource Loading
- Use `director.loadScene` or `director.preloadScene`.
- Use `resources.load` with the specific asset type.
- When loading sprite frames, include `/spriteFrame` in the path.
- Keep resource paths under `assets/resources/` for runtime loading.

### Data & Game Logic
- Game rules are in model classes under `assets/Script/Model/`.
- Views (grid/cell UI) should rely on model outputs; avoid game logic in views.
- Controllers own scene lifecycle, audio, HUD, and high-level state.

### Miscellaneous
- Avoid modifying `temp/` and `library/` outputs; they are generated by Creator.
- Do not remove `.meta` files; they are required for asset tracking.
- Use `sys.localStorage` for small persistent settings (e.g. volume).

## Suggested Workflow for Agents
- Open the repo in Cocos Creator 3.8.6 to run and verify UI changes.
- Make incremental edits in `assets/Script/` and test via Preview.
- Keep engine API usage consistent with existing code patterns.
