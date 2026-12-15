# Recreating ArrangeIt from scratch

A complete, ordered build guide. Follow steps 3 → 8 and you end up with a working
`ArrangeIt` in `mubareksam/Arrangeit`. Steps 1–2 explain *what* and *why*, steps 9–10
cover publishing and verification.

> **Ground rule:** the frontend must run with `npm run dev` in a plain browser (mock
> filesystem) *and* inside Tauri (real filesystem). Every design decision below follows
> from that.

---

## 1. What we are building

Six features, all local-only:

1. **Auto-arrange** — group files into folders by date (year/month/day), type, size range,
   name initial, extension, or name similarity; move or copy; dry-run first; undoable.
2. **Duplicate finder** — exact (SHA-256) plus near-duplicates (audio duration, image
   dimensions, fuzzy names); keep-best suggestion; Recycle Bin deletes.
3. **Batch rename** — token patterns, find/replace, case modes, sequence padding, conflict
   blocking, collision-safe two-phase commit.
4. **Folder styles** — custom folder icons via `desktop.ini` + `attrib +s +h` +
   `ie4uinit -show`.
5. **Preview** — real image/video/audio via the asset protocol, a waveform decoded from the
   file itself, text previews, metadata, and the planned destination for the selected rule.
6. **Themes** — Dusk / Midnight / Amber / Paper, persisted.

### Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Shell | **Tauri 2** | ~6 MB installer, WebView2 instead of bundling Chromium |
| Backend | **Rust** + `walkdir`, `rayon` | parallel stat/hash; no 10k-file UI freeze |
| Hashing | `sha2` (SHA-256) | de-dupe across copies; 24-hex prefix is plenty |
| Media | `lofty` (audio), `image` (dimensions + icon generation) | no external tools |
| Similarity | `strsim` (Rust) / Sørensen–Dice bigrams (TS) | identical behaviour on both sides |
| UI | **React 18 + TypeScript + Vite** | instant HMR, no CSS framework to fight |
| Styling | hand-written CSS custom properties | themes are just `[data-theme]` swaps |

---

## 2. Prerequisites

```bash
rustc --version    # 1.77+
node --version     # 20+
cargo install tauri-cli --version "^2"
```

Windows also needs **WebView2** (preinstalled on Win 11 and current Win 10).
`npm run dev` and `npm run build` work without Rust — only Tauri needs the toolchain.

---

## 3. Scaffold

```bash
mkdir arrangeit && cd arrangeit
git init
npm init -y
npm i react react-dom @tauri-apps/api @tauri-apps/plugin-dialog
npm i -D vite @vitejs/plugin-react typescript @types/react @types/react-dom @tauri-apps/cli
```

**`package.json`** — scripts matter:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "tauri": "tauri",
    "tauri:dev": "tauri dev",
    "tauri:build": "tauri build"
  }
}
```

**`vite.config.ts`** — Tauri needs a fixed port and must ignore the Rust folder:

```ts
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { host: "0.0.0.0", port: 5173, strictPort: true, allowedHosts: true,
            watch: { ignored: ["**/src-tauri/**"] } },
  build: { target: "es2021", outDir: "dist", emptyOutDir: true },
});
```

> `target: "es2021"` is not optional: the engine uses `String.prototype.replaceAll` and
> WebView2 handles it fine, but es2019 output would throw at runtime.

**`tsconfig.json`** — `"lib": ["ES2021", "DOM", "DOM.Iterable"]`, `"jsx": "react-jsx"`,
`strict`, `noUnusedLocals`, `noUnusedParameters`, `noEmit`.

**Enable the asset protocol** (real previews) in `src-tauri/tauri.conf.json`:

```json
"security": { "csp": null, "assetProtocol": { "enable": true, "scope": ["**"] } }
```

`protocol-asset` is a **default** cargo feature of `tauri` 2 — do not disable default features.
Then `convertFileSrc(path)` gives you a `http://asset.localhost/...` URL that `<img>`, `<video>`
and `<audio>` can load directly.

**`index.html`**

```html
<!doctype html>
<html lang="en" data-theme="dark">
  <head><meta charset="UTF-8" /><title>ArrangeIt</title></head>
  <body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body>
</html>
```

**`.gitignore`** — `node_modules`, `dist`, `src-tauri/target`, `src-tauri/gen`.

**`src/main.tsx`** — set the theme before first paint so there is no flash:

```tsx
const theme = (() => { try { return localStorage.getItem("arrangeit.theme") ?? "dusk"; }
                       catch { return "dusk"; } })();
document.documentElement.dataset.theme = theme;
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>);
```

---

## 4. The planner (`src/lib/organizer/`)

This is the heart of the app and it contains **zero I/O**.

`types.ts`

- `FileKind = image | video | audio | document | archive | code | other`
- `KIND_CONFIG` — label, plural, glyph, colour, extensions per kind.
- `ALL_EXTENSIONS` — reverse map built from `KIND_CONFIG` (later kinds win; keep `ts` as
  **code**, not video).
- `AppFile` — `id, name, path, folder, ext, size, kind, modified, hash?, width?, height?,
  duration?, textPreview?`
- `ArrangeRule` — `mode, dateGranularity, sizeRanges, similarityThreshold, action, dryRun`.
- `DEFAULT_SIZE_RANGES` — Tiny <1 MB, Small 1–10, Medium 10–100, Large 100 MB–1 GB, Huge >1 GB.
- `DuplicateGroup`, `DuplicateOptions`, `RenameOptions`, `RenameRow`, `FolderStyle`,
  `StyleStep`, `LogEntry`, `UndoRecord`.

`memory.ts`

Where the planner learns your taste. After a **real** move the destination of each file is
remembered by extension (`ext:wav`), without the numeric prefix (`03_Bounces & Mixes` →
`bounces & mixes`). Two moves in the same direction make a habit; a contrary move erodes the
old count instead of replacing it, so one odd placement cannot rewrite it. A habit is only
ever applied to a folder the chosen structure already has — memory can suggest, never invent.
`smartPlan(files, options, habits)` reports what it used in `report.habits`, and the Smart panel
shows the count with a **Forget** button. The store is `localStorage["arrangeit.habits"]`,
capped at 400 entries.

Dates: `dateFromName()` reads `2024-05-12`, `20240512`, `IMG_20240512_113000` and
`Screenshot 2024-05-12 at 10.22.31`; `isoDate()` prefers a name date over the modified stamp,
because the stamp is usually the day the files were copied off the card.

`taxonomy.ts`

Two levels, on purpose: a **subtype** ("spreadsheet", "subtitle", "camera raw") that explains, and
a **category** (12 of them) that becomes a folder. `classify(file)` reads `~500` extensions; when
an extension is unknown it falls back to the kind, and only then to `other`. `categoryOfFolderName()`
goes the other way — it reads an *existing* folder name back to a category, ignoring `01_` prefixes,
plurals and synonyms (`Codes`, `src`, `Projects` → code), which is what makes reuse possible.

`protected.ts`

Never-move rules: boot files, registry hives, page and swap files, `desktop.ini`, `*.sys`,
`*.efi`, `~$` locks, unfinished downloads, and anything inside `.git`, `node_modules`,
`__pycache__`, `.venv`, `Windows`, `$RECYCLE.BIN`. The Rust scanner has the same list (it does not
even descend); the planner checks again, because a rule that matches a file must never be able to
drag it out.

`tree.ts`

`buildTree(files, root, dirs)` indexes the folders that already exist (relative paths, depth, the
category each name reads as). `reconcileFolders(planned, tree, { reuse, merge })` maps every folder
the plan wants onto that tree, segment by segment — so `2024/Images` can land in `2024/Photo` and a
top-level `Images` can land in `Pictures` — and returns `{ map, reuse, merges, created, prunable }`.
`prunable` is the deepest-first list of folders a merge will empty.

`folders.ts`

`tree.ts` also owns `childFolders()` — the folders the file panel lists above the
files — and `parentOf()` for the Up button and breadcrumbs. The panel used to
render files only, which is why an arranged folder (everything inside a bucket)
looked empty; a folder is now a row you can open, and "empty" means no files and
no subfolders.

`house.ts`

Answers the complaint grouping never did — **128 folders in Downloads** — by
collapsing the whole pile instead of grouping the related few. It is a different
question from `folders.ts` (which asks "do these folders belong together?"):

- **The trunk.** One folder (`HOUSE_NAME = "Organised"`) at the top; every
  top-level folder moves into it, so the count at the top is always 1.
- **Six areas, fixed.** Media · Design · Documents · Projects · Software · Other.
  The number of areas never depends on how many folders there were, and empty
  areas are not created. `PURPOSE_AREA` routes the purpose vocabulary from
  `folders.ts` (`Sound Effects` → Media, `Business` → Documents …), and
  `AREA_BY_CATEGORY` routes the twelve taxonomy categories.
- **Leaves earn their layer.** A folder inside an area (`Media/Sound Effects/…`)
  is only created when ≥2 folders share it, when a folder *is* that name, or when
  the folder already exists. `LEAF_ALIAS` keeps a leaf from repeating its area
  (`Documents/Papers/…`, never `Documents/Documents/…`).
- **Anchors.** A top-level folder already called `Documents` becomes the
  Documents area (`Organised/Documents`) instead of nesting inside a second one;
  the area's other folders collect inside it.
- **Classification** is name first (purpose, then category folder name), then
  contents (>40 % of one category, plus a code-extension heuristic because a
  folder of `.ts` is a project even when the extension table calls it video).
- **Never**: into itself, into its own child, or onto a name already taken at the
  destination — every refused folder carries `{ rel, reason }` in `stays`.
- **Re-runs are safe.** If the house exists, its loose children are the units, so
  a second run tidies the house instead of building `Organised/Organised`.
  Opening the house itself (`inside: true`, root basename = `Organised`) switches
  the card to a read-only summary.

`houseCreatedFolders(plan)` returns the folders a fold creates, deepest first, so
undo can prune them. `housePathFor(name, houseRoot)` is what a *file* plan uses
once the house stands: `arrangePlan(..., { house: "Organised" })` rewrites
`02_Images` → `Organised/Media/Images`, so a run files into the house instead of
opening a new pile at the top.

Undo of a fold reverses the ops (`revertFiles([...ops].reverse())`) — a folder
moved into a folder the same action moved has to come back first — then prunes the
created folders; for anchored areas it also prunes at the restored path
(`Documents/Business`), because the anchor itself has moved back by then.

Plans *directory* moves, and groups related folders under one container. The pipeline is
intents → groups → moves:

1. `folderCandidates()` reads each top-level folder: file count, bytes, dominant category (60 %),
   dominant year, **purpose** from its name, name tokens, and whether it is a *collection* (has
   subfolders).
2. Each candidate gets an **intent**: the container it would join.
   - `similar` — folders are clustered by shared name tokens (`sharedStem`), container = the stem
     (`sfx booms` + `sfx fx` → `SFX`; short lower-case stems are acronyms and get upper-cased).
   - `purpose` — the purpose vocabulary maps words to containers (`foley`, `whooshes`, `ambience` →
     `Sound Effects`; `client`, `invoices` → `Business`; `screen recordings` → `Footage`).
   - `kind` — the dominant file category, preferring a container that already exists for it
     (`Camera Roll` for images).
   - `year` — the dominant year, from the files, falling back to a year in the name.
3. Groups are only kept when they are worth a layer: **≥ 2 members or an existing container**. An
   existing container keeps its own spelling. Guards: never a destination of the file plan, never a
   protected folder, never a folder into itself or its own child, never where a folder of that name
   already exists, never an empty folder.

A run never deletes a source folder: `cleanupEmptied` (default **off**) gates
`emptiedFolders()` and its prune, because Ctrl+Z cannot recreate a deleted
directory. Undo therefore reverts the file moves, prunes the buckets the run
created, and rescans — `scanInto` takes a `recursiveOverride` so the Subfolders
switch does not rescan with the previous value.

`respectFolders` (default on) lives in `engine.ts`: files inside a folder that already has subfolders
are **not lifted out**, so a collection is never dissolved into root-level buckets. The exception is a
duplicate folder being consolidated (its files must move for the merge to work). `emptiedFolders()`
then reports the husks a run leaves behind, and `prune_empty_folders` puts them in the Recycle Bin.

Plans *directory* moves — the layer 2.0.0 left alone. `folderCandidates()` reads each top-level
folder (file count, bytes, dominant category at a 60 % threshold, dominant year), and
`planFolderMoves(files, root, tree, { strategy, destinations, existing })` turns that into moves for
two strategies:

| strategy | target |
| --- | --- |
| `content` | the category container — the *existing* one if the folder tree already has it (`Camera Roll` for images), else `Images` |
| `year` | `<year>/`, from the files' own dates, falling back to a year in the folder name |

Rules that keep it from making a mess: never a folder the file plan writes into (`destinations`),
never a container itself, never a protected folder, never a layer for a single folder unless a
container already exists, never a folder into itself, never an empty folder. Every candidate is
returned, the skipped ones with `status: "skip"` and a human reason — the panel shows the reasons
rather than silently doing nothing.

`engine.ts`

| Function | Contract |
| --- | --- |
| `classify(name)`, `extOf`, `stemOf` | extension → kind, lowercase, no dot |
| `humanBytes`, `formatDate`, `humanDuration` | display helpers |
| `similarity(a, b)` | Sørensen–Dice over character bigrams, 0–100 |
| `normalizeStem(name)` | strips `copy`, `(1)`, leading track numbers, separators |
| `dateBucket(iso, gran)` | `2024`, `2024-07 Jul`, `2024-07-15` |
| `sizeBucket(bytes, ranges)` | matching range label |
| `nameBucket(name)` | `0–9`, `A–F`, `G–L`, `M–R`, `S–Z` |
| `extBucket(name)` | `JPG`, `MP4`, `No extension` |
| `similarityBuckets(files, threshold)` | greedy clustering, de-duplicated labels |
| `arrangePreview(files, rule, basePath)` | **the plan**: `ArrangeItem[]`, marks collisions |
| `summarizeArrange(items)` | per-folder count/bytes/kinds/status |
| `findDuplicates(files, options)` | exact → audio → image → fuzzy, first match wins |
| `keeperSuggestion(group)` | highest resolution → largest → oldest |
| `applyRename(files, options)` | builds `RenameRow[]`, flags conflicts |
| `buildDesktopIni(style)` | CRLF `[.ShellClassInfo]` payload |
| `styleSteps(style, root)` | the four shell commands, for display |
| `waveform(seed, bars=42)` | deterministic xorshift envelope |
| `gradientFor(seed, color)` | stable per-file gradient |

Rules that matter (they are easy to get wrong):

- **Collisions**: group `items` by `folder\name` (lowercased); any bucket with >1 gets
  `status: "collision"` and is skipped at execution time.
- **Similarity mode**: clusters of one file go to a shared `Unmatched` folder — otherwise you
  get a folder per file.
- **Audio near-dupes**: duration within 5 s counts as 95 % evidence; that is how
  `Midnight Drive.mp3`, `01 - midnight drive.mp3` and `midnight drive (remaster).mp3` land
  in one group.
- **Image near-dupes**: identical dimensions plus a ≥60 % name score.
- **Rename**: patterns keep the *original* extension casing (`IMG_0421.HEIC` → `.HEIC`);
  case modes apply to the stem only; sanitise `<>:"/\|?*`, trailing dots and spaces.

`mockData.ts` — 36 messy demo files (duplicate photos, two invoices, three audio takes,
zip backups), `DEMO_ROOT = "C:\\Users\\Sam\\Desktop"`, `DEMO_LOG`, `DEMO_FOLDER_STYLES`.

`bridge.ts` — one function per command. Each branches on
`"__TAURI_INTERNALS__" in window`: `invoke<T>(...)` natively, otherwise a short `await wait()`
against the demo data. `pickFolder()` uses `@tauri-apps/plugin-dialog` and simply returns
`null` in the browser.

---

## 5. The UI

`index.css` first — design tokens per theme:

```css
[data-theme="dusk"] { --bg:#0a0d13; --panel:#121822; --line:#222d3d;
  --text:#e8eef7; --accent:#5b9dff; --accent-2:#8b7bff; --ok:#34d399;
  --danger:#fb7185; --glow: radial-gradient(900px 340px at 12% -8%, #1d3a6b, transparent 62%); }
```

Then the 12-column workspace:

```css
.workspace { display:grid; grid-template-columns: 3fr 6fr 3fr; gap:12px; padding:12px; }
@media (max-width: 1180px) { .workspace { grid-template-columns: 3.4fr 5fr; } .preview { display:none; } }
@media (max-width: 820px)  { .workspace { grid-template-columns: 1fr; } .tabbar { display:none; } }
```

`App.tsx` owns all state:

```
theme, tab, files, root, selection:Set, activeId,
rule, scope, dupOptions, scanned, keepers, pending,
renameOptions, styles, activeFolder, steps, log, actions, busy, toast
```

Derived with `useMemo` (never stored): `selectedFiles`, `scopedFiles`, `items`,
`summary`, `duplicateGroups`, `renameRows`, `activeFile`, `activeTarget`, `folders`,
`undoStack`.

### The undo model

One list is the source of truth: `actions: UndoRecord[]` (newest first, capped at
100). Each record is one *user-visible* action — a move run, a folder grouping, a
rename sweep, a duplicate sweep, a style or an auto-style sweep — not one file.
It carries `at` (timestamp), optional `note`, `reversible` (default `true`) and
`undone`. `undoStack` is only a derived filter over `!undone`, so an undone action
stays in the list to be struck through instead of vanishing.

`pushUndo(record, extra)` appends the record, stores its file ops in
`undoCreated` (the folders the action created), and returns its id, which is
threaded into `pushLog(kind, msg, detail, actionId)` so the matching log line is
bound to the same row. `reverters: Map<id, () => Promise<{ok, detail}>>` covers
actions that are not plain file moves (styles, the Recycle-Bin toggle);
everything else falls back to `revertFiles(ops)` from the bridge.

`handleUndo(record?)` is the only way back: it picks the given record or the
newest in `undoStack`, refuses when the record is `undone` or `reversible:false`
(toast + log instead), runs the reverter or `revertFiles`, cleans up the folders
the action created, marks the record `undone`, clears `lastRun`, prunes the
buckets, rescans the root and logs an `undo` event. `Ctrl+Z` and **Undo last**
call it with no argument.

`revertFiles` returns `{restored, failures}`. On Windows a delete cannot be
undone — `restoreDeleted` returns failures there, which is why duplicate sweeps
are recorded with `reversible: false` and the reason in `note`; the browser demo
keeps a `trash` array and restores from it.

Handlers: `runScan`, `chooseFolder`, `handleArrange` (updates file folders/paths after a real
move so later plans are correct), `handleFoldHouse` (the house — one folder, six areas),
`selectAllExtras`, `handleDeleteDuplicates`, `handleRename`, `updateStyle`,
`handleApplyStyle`, `applyStyleTo`, `handleUndo` (any action, by record), `toggle`, `toggleAll`.

Components:

- `TopBar` — brand, folder pill (click to pick), rescan, tab bar with counts, 4 theme chips,
  undo.
- `FileList` — search, kind filter chips, select-all, selection byte counter, Ctrl/⌘ click.
- `PreviewPane` — image tile (gradient + dimensions), audio **42-bar waveform** with real
  transport math against `duration`, video poster, text preview, metadata grid, “arranges
  into” badge, reveal button.
- `tabs/FoldCard` — the house: 25 → 1 count, the tree it will build, one button.
- `tabs/ArrangeTab` — 8 mode cards, mode-specific options, Move/Copy + dry-run, stats,
  per-folder summary table, sample rows, footer CTA.
- `tabs/DuplicatesTab` — option toggles, fuzzy slider, stats, expandable groups with keeper
  radio, “select extras”, Recycle CTA.
- `tabs/RenameTab` — pattern + token chips, find/replace, case segmented, start/padding,
  before → after list with conflict rows.
- `tabs/FoldersTab` — folder tiles with live icons, glyph grid, swatches, tooltip,
  `.ini` preview, applied shell steps.
- `tabs/LogTab` — one newest-first timeline of actions and events; each action row has
  its own Undo (disabled with a reason when not reversible), plus **Undo last** and
  **Clear** in the head, and the theme grid.
- `ui.tsx` — `Badge`, `Toggle`, `Segmented`, `Stat`, `Empty`, `Spinner`, `KindDot`, `FileGlyph`.

Keyboard: `1`–`6` tabs, `Ctrl/⌘+Z` undoes the newest action, `Ctrl+K` palette,
`Enter` run plan; ignored while typing in inputs.

---

## 6. The Rust backend (`src-tauri/`)

`Cargo.toml` (essentials):

```toml
[lib]
name = "arrangeit_lib"
crate-type = ["staticlib", "cdylib", "rlib"]

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
tauri-plugin-dialog = "2"
serde = { version = "1", features = ["derive"] }
walkdir = "2"
rayon = "1"
sha2 = "0.10"
blake3 = "1"
lofty = "0.21"
image = { version = "0.25", default-features = false, features = ["jpeg","png","webp","gif","tiff","bmp"] }
chrono = "0.4"
dirs = "5"

[target.'cfg(windows)'.dependencies]
trash = "5"
```

`build.rs` is one line: `tauri_build::build()`.
`main.rs` hides the console in release and calls `arrangeit_lib::run()`.

`tauri.conf.json` — the three fields that break builds if wrong:

```json
{ "identifier": "com.arrangeit.app",
  "build": { "devUrl": "http://localhost:5173", "frontendDist": "../dist",
             "beforeDevCommand": "npm run dev", "beforeBuildCommand": "npm run build" },
  "bundle": { "active": true, "targets": ["nsis","msi"],
              "icon": ["icons/32x32.png","icons/128x128.png","icons/128x128@2x.png",
                       "icons/icon.icns","icons/icon.ico"] } }
```

`capabilities/default.json` — Tauri 2 denies everything by default:

```json
{ "identifier": "default", "windows": ["main"],
  "permissions": ["core:default", "dialog:default"] }
```

`model.rs` — `#[serde(rename_all = "camelCase")]` on every struct so the TS types deserialise
directly. Also `kind_for_ext`, `human_bytes`, `sanitize_segment`, `uniquify` (`name (2).ext`).

`commands/scan.rs`

- `WalkDir` (or `max_depth(1)` when `recursive == false`), cap 50 000 files → `truncated`.
- `paths.par_iter().filter_map(build_file)` — rayon.
- `build_file`: metadata, id = first 12 hex of `blake3(path)`, SHA-256 prefix (24 hex) for
  files ≤ 256 MB, `image::image_dimensions` for images, `lofty::Probe` duration for
  audio/video, 600-char text preview for documents/code.
- Timestamps via `chrono::DateTime::<Utc>::from(system_time).to_rfc3339_opts(Secs, true)`.

`commands/arrange.rs`

- Iterate the plan; skip items whose `status != "ok"`; `create_dir_all`; `uniquify`;
  `fs::rename` with a copy+delete fallback for cross-volume moves; `fs::copy` for copy mode.
- `dry_run` performs everything except the actual write and still returns the entry list.
- Returns `{ action, performed, failures, entries, undo }`.

`commands/duplicates.rs`

- `trash::delete` on Windows (Recycle Bin), `remove_file` elsewhere or when recycling is off.
- Sums `freed` from metadata *before* deleting.

`commands/rename.rs` — **two-phase commit**:

1. every source → `.arrangeit-tmp-<i>` in the same directory,
2. every temp → final name.

That is the only way `a.jpg → b.jpg` while `b.jpg → c.jpg` in one batch cannot lose data.

`commands/style.rs`

- `render_icon(color, glyph)` — 64×64 RGBA folder silhouette (rounded rects, tab shading)
  with a white glyph drawn via point-in-polygon (star, play triangle, book, note, camera,
  briefcase, flask).
- `ico_bytes` — hand-rolled ICO container with a PNG payload (Vista+ accepts it).
- `desktop_ini` — CRLF `[.ShellClassInfo]` with `InfoTip`, `IconResource`, `IconFile`,
  `IconIndex`, plus a `[ViewState]` block.
- `attrib(&["+r", folder])`, `attrib(&["+s"/"+h", ini])`, `ie4uinit.exe -show` — all
  spawned with `CREATE_NO_WINDOW` so no console flashes.
- `reveal_in_explorer` — `explorer /select,` on Windows, `open -R` on macOS, `xdg-open`
  elsewhere.

`lib.rs` registers them:

```rust
tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .invoke_handler(tauri::generate_handler![
        scan_folder, execute_arrange, delete_duplicates,
        rename_files, apply_folder_style, reveal_in_explorer])
    .run(tauri::generate_context!())
    .expect("error while running ArrangeIt");
```

> Tauri converts JS camelCase arguments to Rust snake_case automatically, so
> `invoke("execute_arrange", { dryRun })` binds to `dry_run: bool`.

---

## 7. Icons

The brand is generated from two masters kept in `docs/brand/source/`:

- `mark.png` — the stacked-chevron mark, transparent, 1000×1000.
- `lockup-sheet.jpg` — the designer's sheet: the same mark above the wordmark.

```bash
npm run brand          # alias: npm run icons
```

That writes `src-tauri/icons/*` (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`,
`icon.icns`, the Windows Store logos), `docs/icon.png`, the light/dark lockups in
`docs/brand/`, and the web copies in `public/`. The `.ico` is written by hand: Windows only
honours PNG-compressed entries at 256 px, so 16–128 must be 32-bit DIBs.

> **The icon lives in three places and all three must agree.** The `.ico` on disk, the resource
> `tauri-build` embeds into the `.exe`, and the copy Explorer keeps in its cache. `build.rs`
> prints `cargo:rerun-if-changed` for `icons/icon.ico`, `icons/icon.png` and `tauri.conf.json`,
> so a cached `target/` cannot ship yesterday's artwork inside a new installer; the CI step
> *Verify the exe carries the new icon* extracts the icon from the built executable and fails
> the build if it is still the old violet monogram. `src-tauri/nsis/hooks.nsh` then runs
> `SHChangeNotify` + `ie4uinit.exe -show` after install, and `nsis.installerIcon` /
> `uninstallerIcon` point at the same file.

`src-tauri/nsis/hooks.nsh` also registers the Explorer context menu (`Directory\shell\ArrangeIt`
and `Directory\Background\shell\ArrangeIt`). The app reads that folder from its own command
line: `launch_folder()` in `lib.rs` takes the first argument that is a directory, stores it in
managed state, and `startup_folder` hands it to the UI, which prefers it over last session's
folder.

---

## 7b. Scan progress and pruning

`scan_folder` takes an injected `tauri::AppHandle` (JS signature unchanged) and emits
`scan:progress` events:

```json
{ "stage": "indexing" | "reading" | "hashing" | "done", "done": 4210, "total": 6800, "current": "Projects" }
```

`stage: "indexing"` has `total: 0` on purpose — the rail shows a running count instead of a
percentage until a percentage is honest. The UI subscribes through
`listenScanProgress()` in `bridge.ts` (the browser demo synthesises the same events).

`scan_folder` also returns `dirs` — every directory under the root, relative and forward-slashed,
empty ones included — which is what makes merging empty duplicates possible.

`prune_empty_folders(root, candidates, dryRun)` deletes only directories that are **empty**,
deepest first, through the `trash` crate so they land in the Recycle Bin.

---

## 7c. Moving folders

`move_folders(root, moves, dryRun)` takes `{ from, to }` pairs relative to the root, refuses `..`,
renames with `fs::rename` (same volume — a cross-volume folder move is reported as a failure rather
than silently copied), and returns the same `FolderOutcome` shape as `execute_arrange`, including an
`UndoRecord`. Undo goes through `revert_files`, and `model::move_file` renames directories instead of
copying them, so a moved folder comes back in one step.

---

## 8. Build

```bash
npm install
npm run build                 # tsc --noEmit && vite build → dist/
cargo tauri dev               # window with HMR
cargo tauri build             # release bundle
```

Outputs:

```
src-tauri/target/release/bundle/nsis/ArrangeIt_1.0.0_x64-setup.exe
src-tauri/target/release/bundle/msi/ArrangeIt_1.0.0_x64_en-US.msi
```

Verify before shipping:

- [ ] `npm run build` passes with zero TypeScript errors.
- [ ] Browser demo: all five tabs render, plans update live, nothing calls `localhost`.
- [ ] `cargo tauri dev`: folder picker opens, scan fills the list, rescan works.
- [ ] Dry run leaves the filesystem untouched; the real run creates folders and `Undo` appears.
- [ ] Duplicates: only the keeper is disabled; recycling frees the quoted bytes.
- [ ] Rename: swapping two names succeeds (two-phase commit).
- [ ] Folder style: icon appears after `ie4uinit -show` (or F5 in Explorer); applying twice
      still succeeds, and **Remove style** restores the default folder.
- [ ] Previews: an image renders, a video plays, an audio file plays with a waveform that
      matches the sound.
- [ ] The file list is empty on first launch until a folder is chosen — no demo data leaks
      into the packaged app.

---

## 9. Publishing

```bash
gh repo create mubareksam/Arrangeit --public --source=. --remote=origin --push
git push -u origin main
```

**Shipping without a local Rust toolchain:** `.github/workflows/build-windows.yml` builds the
installer on `windows-latest` and attaches it to a release, so users just download the `.exe`.
Bump `version` in `package.json`, `src-tauri/Cargo.toml` and `tauri.conf.json` together; keep
`productName: "ArrangeIt"` and `identifier: com.arrangeit.app` **unchanged** so NSIS upgrades
the previous install in place instead of installing a second copy.

If the push fails with **403 "Resource not accessible by personal access token"**, the GitHub
App installation is scoped to selected repositories: GitHub → Settings → Applications →
*Installations* → configure → tick `Arrangeit` → Save, then push again.

---

## 10. Final tree

```
Arrangeit/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── CREATION_GUIDE.md · CREATE_REPO.md · README.md · LICENSE
├── src/
│   ├── main.tsx · index.css · App.tsx
│   ├── components/
│   │   ├── TopBar.tsx · FileList.tsx · PreviewPane.tsx · ui.tsx
│   │   └── tabs/{ArrangeTab,DuplicatesTab,RenameTab,FoldersTab,LogTab}.tsx
│   └── lib/organizer/{types,engine,mockData,bridge}.ts
└── src-tauri/
    ├── Cargo.toml · build.rs · tauri.conf.json
    ├── capabilities/default.json
    ├── icons/…
    └── src/
        ├── main.rs · lib.rs · model.rs
        └── commands/{mod,scan,arrange,duplicates,rename,style}.rs
```
