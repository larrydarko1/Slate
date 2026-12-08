<img src="public/banner.png">

Slate is a **free and open-source, canvas-based spreadsheet app** for desktop built with **Electron**, **Vue 3**, and TypeScript. Inspired by Apple Numbers, Slate brings a design-forward, layout-first spreadsheet experience to every platform — tables, charts, and text boxes arranged freely on an infinite canvas.

> **Note:** Slate is a native desktop app. All files are saved as `.slate` files on your local machine.
>
> **Prebuilt binaries are published for Linux only.** The source is MIT licensed and still runs on
> macOS — see [Other platforms](#other-platforms) to build it yourself.

# Demo

![Slate Demo](./public/demo.png)

## Features

### Canvas & Layout

- **Canvas-based workspace** — tables, charts, and text boxes on an infinite pannable, zoomable canvas
- **Multi-canvas support** — organize your work across multiple canvases (like sheets/tabs)
- **Rich text boxes** — free-form text with font, color, alignment, and border controls
- **Dark & light themes**

### Spreadsheet

- **Formula engine** — 33 built-in functions (SUM, AVERAGE, IF, CONCAT, DATE, and more) with relative and absolute (`$A$1`) cell/range references
- **Cross-table & cross-canvas references** — reference cells across tables and canvases in formulas
- **Cell formatting** — bold, italic, text/fill colors, alignment, font family
- **Cell merging** — merge and unmerge arbitrary rectangular regions
- **Move cells** — press and hold a selection, then drag it elsewhere in the table; formulas pointing at it follow
- **Autofill** — drag the fill handle to repeat values and formulas or continue a series of numbers or dates, or double-click it to fill a column down to the end of the data
- **Smart cell types** — auto-detection of numbers, percentages, currency (USD/EUR), dates, URLs, booleans, and text
- **Checkbox cells** — tick and untick with a click or Space; formulas read them as TRUE or FALSE
- **Star rating cells** — rate from one to five stars with a click or a digit key; formulas read them as numbers
- **Stepper cells** — step a number up or down with a click or Alt+Up/Down, within a range you set beside the table

### Charts

- **7 chart types** — Bar, Line, Area, Pie, Doughnut, Scatter, and Radar
- **Auto-updating data binding** — charts update live as spreadsheet data changes

### Files

- **Native file format** — `.slate` files (JSON-based, versioned)
- **Linux builds** — AppImage, deb, rpm and tar.gz (macOS builds from source)

## Getting Started

### Prerequisites

- Node.js 24 or newer
- npm 11 or newer

Both are enforced by the `engines` field, and CI builds on the same major.

### Setup

1. **Clone the repository**

```sh
git clone https://github.com/larrydarko1/slate.git
cd slate
```

2. **Install dependencies**

```sh
npm install
```

3. **Run in development mode**

```sh
npm run dev
```

### Testing

```sh
npm test            # single run
npm run test:watch  # watch mode
```

### Building for Production

```sh
# Build for Linux — the platform this project releases
npm run build:linux

# Build for macOS — unreleased, self-build only (see Other platforms)
npm run build:mac
```

Builds are output to the `dist-electron/` directory:

- **Linux:** `.AppImage`, `.deb`, `.rpm`, and `.tar.gz`
- **macOS:** `.dmg` installer (Apple Silicon / arm64)

Building the `.rpm` needs the `rpm` tool on the build machine (`sudo apt-get install rpm`
on Debian/Ubuntu); the other Linux targets have no extra prerequisite. `build:mac` has to run
on a Mac.

## Other platforms

Releases carry Linux packages only. macOS is not shipped because the app would need a paid Apple
developer certificate to install cleanly, and an ad-hoc signature is rejected by Gatekeeper often
enough — the "app is damaged" dialog — that the download caused more problems than it solved.

The macOS build target is still in the repository and is deliberately kept working. Slate is MIT
licensed, so if you want it on a Mac, build it:

```sh
git clone https://github.com/larrydarko1/slate.git
cd slate && npm ci && npm run build:mac
```

The `.dmg` lands in `dist-electron/`, ad-hoc signed for the machine that built it. Nothing about the
app is macOS-crippled — the platform-specific main-process paths (the `open-file` association and the
dock's window-all-closed behaviour) are all still there.

What "unsupported" means in practice: the maintainer does not run macOS and cannot reproduce or
verify anything there. Bug reports from self-built platforms are welcome and will be read, but they
are fixed on a best-effort basis, and CI never builds or tests them. The same applies to Windows,
which has no build target at all — `electron-builder --win` may well work, but nobody has checked.

## Releases

Slate gets a feature release four times a year, on the second Tuesday of March, June, September and December. A bug that loses data, opens a security hole, crashes Slate, stops it opening or saving, or breaks a common task with no workaround is fixed within 7 days of being confirmed, in a release of its own. What the next release contains is listed under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md); if that list is empty on a release day, there is no release that quarter.

## Tech Stack

- **Desktop:** Electron 44, electron-vite 5
- **Frontend:** Vue 3, TypeScript (strict), SCSS
- **Charts:** [Chart.js](https://www.chartjs.org/) + [vue-chartjs](https://vue-chartjs.org/)
- **IPC validation:** [Zod](https://zod.dev/) — every channel argument is parsed before use
- **Logging:** electron-log, rotating at 1 MB
- **Testing:** Vitest + jsdom, 80% coverage enforced
- **Code Quality:** [@larrydarko/lint-config](https://www.npmjs.com/package/@larrydarko/lint-config) — one shared package that bundles ESLint (flat config), Prettier, Stylelint, knip, jscpd, Husky + lint-staged + commitlint, and the CI gates
- **Build:** electron-vite + Electron Builder

## Project Structure

```
slate/
├── electron.vite.config.ts        # Unified build config (main + preload + renderer)
├── vitest.config.ts               # Vitest config (node + jsdom projects)
├── eslint.config.js               # ESLint, via the shared config plus per-process wiring
├── commitlint.config.js           # Conventional commit enforcement
├── larry.config.ts                # The 15 quality gates and their options, run by `npm run check`
├── src/
│   ├── main/                      # Electron main process
│   │   ├── index.ts               #   BrowserWindow, navigation & permission policy,
│   │   │                          #   single-instance lock, IPC registration
│   │   ├── lib/
│   │   │   ├── config.ts          #   The only module that reads process.env
│   │   │   └── logger.ts          #   electron-log wrapper, 1 MB rotation
│   │   └── services/              #   One module per IPC domain; each owns its channels
│   │       ├── file.ts            #   dialog:save/open, file:write/read — atomic writes
│   │       ├── log.ts             #   log:error/warn/info/debug
│   │       └── shell.ts           #   shell:openExternal — http/https only
│   ├── preload/                   # contextBridge — the one renderer ↔ main bridge
│   │   └── index.ts               #   Every channel a string literal, never a parameter
│   ├── schemas/                   # The IPC wire contract, shared by preload and main
│   │   ├── electron.d.ts          #   The contextBridge contract
│   │   ├── file.ts                #   Path/traversal/extension/size rules (Zod)
│   │   ├── log.ts                 #   Log entry shape
│   │   └── shell.ts               #   External URL scheme allowlist
│   └── renderer/                  # Vue 3 SPA
│       ├── index.html             #   Document shell and the Content Security Policy
│       ├── App.vue                #   Root component (provides spreadsheet state)
│       ├── main.ts                #   Vue entry point
│       ├── styles/                #   SCSS design system
│       │   ├── index.scss         #     Entry point — imported once by main.ts
│       │   ├── _variables.scss    #     Scales, theme maps, aliases & mixins — injected into every SFC
│       │   ├── _theme.scss        #     Emits the theme maps as CSS custom properties
│       │   ├── _base.scss         #     Document typography, element defaults
│       │   └── components/        #     Shared button, canvas & placeholder styles
│       ├── components/            #   Vue components
│       │   ├── SpreadsheetTable.vue    # Table grid, cell editing, keyboard nav
│       │   ├── CanvasWorkspace.vue     # Infinite canvas with pan/zoom
│       │   ├── CanvasChart.vue         # Chart element on canvas
│       │   ├── CanvasTextBox.vue       # Rich text box element
│       │   ├── CanvasTabs.vue          # Multi-canvas tab bar & zoom controls
│       │   ├── Toolbar.vue             # File, insert & theme row
│       │   ├── FormatBar.vue           # Formatting row for the selection
│       │   ├── FormulaBar.vue          # Formula input with token coloring
│       │   ├── ContextMenu.vue         # Reusable right-click menu
│       │   ├── canvas/                 # ResizeHandles
│       │   ├── chart/                  # ChartConfigPanel
│       │   ├── table/                  # NotePopup, NoteEditor
│       │   └── toolbar/                # Color, font & cell-type pickers
│       ├── composables/           #   Composable modules
│       │   ├── useSpreadsheet.ts       # Orchestrator — wires all sub-composables
│       │   ├── useChartData.ts         # Chart.js data binding & theme integration
│       │   ├── useDragResize.ts        # Shared drag-to-move & resize for canvas objects
│       │   ├── spreadsheet/            # Domain factories — createX, see note below
│       │   │   ├── state.ts            #   Shared reactive state
│       │   │   ├── helpers.ts          #   Finders, z-index, selection & name patterns
│       │   │   ├── cells.ts            #   Cell access, values, formatting, notes
│       │   │   ├── editing.ts          #   Editing lifecycle — commit, cancel, clear
│       │   │   ├── selection.ts        #   Cell/row/column/range selection & keyboard nav
│       │   │   ├── canvases.ts         #   Canvas CRUD, zoom, tab reordering
│       │   │   ├── tables.ts           #   Table CRUD, row/column & bulk operations
│       │   │   ├── merge.ts            #   Cell merge/unmerge
│       │   │   ├── clipboard.ts        #   Copy, cut, paste, fill
│       │   │   ├── formulas.ts         #   Formula edit mode, tokens, reference insertion
│       │   │   ├── charts.ts           #   Chart CRUD & data selection
│       │   │   ├── textBoxes.ts        #   Text box CRUD
│       │   │   ├── fileOps.ts          #   Serialization, deserialization, migration
│       │   │   ├── formulaEngine.ts    #   Recalculation, reference & name rewriting
│       │   │   ├── undoRedo.ts         #   Undo/redo stack, auto-nesting, batching
│       │   │   ├── tableSort.ts        #   Column sorting
│       │   │   ├── tableReorder.ts     #   Row/column reordering
│       │   │   └── engine/             #   Formula engine (pure functions)
│       │   │       ├── tokenizer.ts    #     Lexer — formula string → tokens
│       │   │       ├── parser.ts       #     Recursive-descent → AST
│       │   │       ├── evaluator.ts    #     AST → computed value (33 functions)
│       │   │       ├── formula.ts      #     Public API (evaluate, extractRefs)
│       │   │       ├── cellTypes.ts    #     Type detection, parsing, formatting
│       │   │       └── dates.ts        #     Date serials, parsing, display
│       │   └── table/                  # Table-level UI composables
│       │       ├── useCellMove.ts            # Press-and-hold drag to move cells
│       │       ├── useFillHandle.ts          # Drag-to-fill (autofill)
│       │       ├── useRowColReorder.ts       # Header selection & drag-to-reorder
│       │       ├── useTableStructure.ts      # Table move, column resize, add row/col
│       │       ├── useTableCellRendering.ts  # Cell class & style computation
│       │       ├── useTableContextMenus.ts   # Right-click menu builders
│       │       └── useTableNotes.ts          # Note popup & editor state
│       └── types/                 #   TypeScript definitions
│           ├── spreadsheet.ts         # Data types, factory functions, constants
│           └── contextMenu.ts         # Right-click menu shape
├── tests/                         # Mirrors src/ — Vitest + jsdom
├── public/                        # Static assets
└── build/                         # App icons and DMG background
```

> **Naming note:** the two `composables/` subtrees follow different conventions on
> purpose. Modules under `spreadsheet/` are **factories** — they export `createCells`,
> `createTables`, … and are instantiated once by `useSpreadsheet.ts`, closing over the
> shared `state.ts`. Modules under `table/` (and the three at the top level) are true
> **composables** — they export `useFillHandle`, `useTableNotes`, … and own their own
> reactive state, so each is called per component instance. A file whose name starts
> with `use` must export that exact name; the `code-style` gate enforces it.

## Quality Gates

Beyond lint and tests, the repo enforces its own architecture. Each gate comes from
[@larrydarko/lint-config](https://www.npmjs.com/package/@larrydarko/lint-config), and
[larry.config.ts](larry.config.ts) holds only this repo's answers. `npm run check` runs them all and
`npx larry check ipc-standards` runs the ones named. `npm run ci:check` runs the same list CI does,
so a red check is always reproducible locally:

| Gate                      | Enforces                                                            |
| ------------------------- | ------------------------------------------------------------------- |
| `audit`                   | No high/critical production advisories outside a reasoned allowlist |
| `package-json`            | Manifest metadata, semver ranges, field order, `os` ↔ build parity  |
| `pipeline`                | Job timeouts, SHA-pinned actions, least-privilege workflow tokens   |
| `code-style`              | Casing, file-length ratchet, SFC block order, comment formats       |
| `declaration-order`       | Canonical declaration order within every module                     |
| `html-standards`          | Document shell, CSP directives, no remote subresources              |
| `scss-standards`          | Token parity across themes, the style barrel, no remote assets      |
| `refactoring`             | No stray deferral markers                                           |
| `ipc-standards`           | Every channel documented, reachable, validated, and bridged         |
| `electron-security`       | Electron process model, navigation, permissions, HTML sinks         |
| `error-handling/electron` | IPC handlers contain their failures; no silent swallows             |
| `duplication`             | Copy-paste duplication                                              |
| `dead-code`               | Unused files, exports and dependencies                              |
| `testing`                 | Test layout, naming and coverage thresholds                         |
| `tsconfigs`               | Compiler flags stay at the standard; no Node types in the renderer  |

## Contributing

No Contributors. See [CONTRIBUTING.md](.github/CONTRIBUTING.md).

## Code of Conduct

This project follows the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md).

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.
