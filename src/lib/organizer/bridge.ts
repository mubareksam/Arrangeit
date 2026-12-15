/**
 * Bridge between the planner and the native layer.
 *
 * Every function here is a thin wrapper over a Rust command. When the app runs in
 * a plain browser (`npm run dev`) the same call is answered from the demo dataset —
 * but only there. In the packaged app there is **no mock fallback**: if the disk
 * says a folder is empty, the UI shows an empty folder.
 */

import type {
  AppFile,
  ArrangeAction,
  ArrangeItem,
  FolderStyle,
  RenameRow,
  StyleStep,
  UndoOp,
  UndoRecord,
} from "./types";
import { DEMO_ROOT, MOCK_FILES, MOCK_FOLDERS } from "./mockData";
import { humanBytes, styleSteps, uid } from "./engine";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Local file URL that the webview is allowed to load (asset protocol). */
export function assetUrl(path: string): string {
  if (!isTauri() || !path) return "";
  const internals = (window as unknown as { __TAURI_INTERNALS__: { convertFileSrc: (p: string) => string } })
    .__TAURI_INTERNALS__;
  return internals.convertFileSrc(path);
}

async function invokeTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const mod = await import("@tauri-apps/api/core");
  return mod.invoke<T>(command, args);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/* ------------------------------------------------------------------ */
/* Scan                                                                */
/* ------------------------------------------------------------------ */

export interface ScanResult {
  files: AppFile[];
  root: string;
  elapsedMs: number;
  truncated: boolean;
  /** Directories under the root, relative and forward-slashed. */
  dirs: string[];
}

export interface ScanProgress {
  stage: "indexing" | "reading" | "hashing" | "done";
  done: number;
  total: number;
  current: string;
}

/** Demo-mode listeners; in the desktop app the events come from Rust. */
const demoProgress = new Set<(progress: ScanProgress) => void>();

/**
 * Live scan progress. `total` is 0 while the scanner is still counting, so the
 * UI only shows a percentage once it can be honest about it.
 */
export async function listenScanProgress(handler: (progress: ScanProgress) => void): Promise<() => void> {
  if (!isTauri()) {
    demoProgress.add(handler);
    return () => demoProgress.delete(handler);
  }
  const mod = await import("@tauri-apps/api/event");
  return mod.listen<ScanProgress>("scan:progress", (event) => handler(event.payload));
}

/** Sends the empty leftovers of a merge to the Recycle Bin. */
export async function pruneEmptyFolders(
  root: string,
  candidates: string[],
  dryRun = false,
): Promise<{ removed: string[]; kept: string[] }> {
  if (dryRun || candidates.length === 0) return { removed: dryRun ? candidates : [], kept: [] };
  if (!isTauri()) return { removed: candidates, kept: [] };
  return invokeTauri<{ removed: string[]; kept: string[] }>("prune_empty_folders", { root, candidates, dryRun });
}

/**
 * The folder ArrangeIt was launched with — set when a folder is opened through
 * the Explorer context menu (`ArrangeIt.exe "C:\Some\Folder"`).
 */
export async function startupFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return await invokeTauri<string | null>("startup_folder");
  } catch {
    return null;
  }
}

/**
 * The demo's "disk". The browser build has no filesystem, so the seeded folders
 * stand in for one — including browsing into them, so the folder list, the
 * breadcrumbs and the Up button behave the same as they do on Windows.
 */
const DEMO_DIRS = MOCK_FOLDERS.map((folder) => folder.name);

function demoRelative(path: string): string {
  const base = DEMO_ROOT.toLowerCase();
  const normalized = (path || "").replace(/\//g, "\\").replace(/\\+$/, "");
  const lower = normalized.toLowerCase();
  if (lower === base) return "";
  if (!lower.startsWith(`${base}\\`)) return "";
  return normalized.slice(DEMO_ROOT.length + 1);
}

export async function scanFolder(path: string, recursive = true, hash = false): Promise<ScanResult> {
  const started = performance.now();
  if (isTauri()) {
    // No fallback: whatever the disk returns is what the user sees.
    const result = await invokeTauri<{ files: AppFile[]; root: string; truncated: boolean; dirs: string[] }>(
      "scan_folder",
      { path, recursive, hash },
    );
    return { ...result, elapsedMs: Math.round(performance.now() - started) };
  }
  // Browser demo: the same progress shape the desktop app emits, so the rail is
  // exercised without a Rust build.
  const total = MOCK_FILES.length;
  for (let step = 1; step <= 8; step += 1) {
    await wait(45);
    const progress: ScanProgress = {
      stage: step < 3 ? "indexing" : "reading",
      done: Math.round((total * step) / 8),
      total: step < 3 ? 0 : total,
      current: step === 1 ? "Desktop" : "",
    };
    for (const listener of demoProgress) listener(progress);
  }
  for (const listener of demoProgress) listener({ stage: "done", done: total, total, current: "" });
  const rel = demoRelative(path);
  const scopeRoot = rel ? `${DEMO_ROOT}\\${rel.replace(/\//g, "\\")}` : DEMO_ROOT;
  const scoped = rel
    ? MOCK_FILES.filter((file) => file.folder.toLowerCase() === rel.toLowerCase()).map((file) => ({
        ...file,
        path: `${scopeRoot}\\${file.name}`,
        folder: rel,
      }))
    : MOCK_FILES.map((file) => ({ ...file }));

  return {
    files: rel || recursive ? scoped : scoped.filter((file) => file.folder === baseNameOf(DEMO_ROOT)),
    root: scopeRoot,
    elapsedMs: Math.round(performance.now() - started),
    truncated: false,
    dirs: rel ? [] : DEMO_DIRS,
  };
}

export interface FolderEntry {
  name: string;
  path: string;
  files: number;
  bytes: number;
}

/** Immediate sub-folders, including empty ones (used by Folder styles). */
export async function listFolders(path: string): Promise<FolderEntry[]> {
  if (isTauri()) {
    return invokeTauri<FolderEntry[]>("list_folders", { path });
  }
  await wait(120);
  const rel = demoRelative(path);
  if (rel) return [];
  return MOCK_FOLDERS.map((folder) => ({
    name: folder.name,
    path: `${DEMO_ROOT}\\${folder.name}`,
    files: folder.count,
    bytes: folder.bytes,
  }));
}

function baseNameOf(path: string): string {
  return path.split(/[\\/]+/).filter(Boolean).pop() ?? path;
}

export interface FileInfo {
  width?: number;
  height?: number;
  duration?: number;
  textPreview?: string;
  audioBitrate?: number;
}

/** Cheap on-demand detail for a single file (only what the preview needs). */
export async function inspectFile(path: string): Promise<FileInfo> {
  if (isTauri()) {
    return invokeTauri<FileInfo>("inspect_file", { path });
  }
  const mock = MOCK_FILES.find((file) => file.path === path);
  return {
    width: mock?.width,
    height: mock?.height,
    duration: mock?.duration,
    textPreview: mock?.textPreview,
  };
}

/** Renames folders — the native side uses the same two-phase commit as files. */
export async function renameFolders(pairs: { from: string; to: string }[], dryRun = false): Promise<RenameOutcome> {
  if (isTauri()) {
    return invokeTauri<RenameOutcome>("rename_files", { pairs, dryRun });
  }
  await wait(220);
  return {
    renamed: dryRun ? 0 : pairs.length,
    failures: 0,
    errors: [],
    undo: dryRun
      ? null
      : {
          id: `undo-${Date.now()}`,
          kind: "rename",
          label: `Renamed ${pairs.length} folder${pairs.length === 1 ? "" : "s"}`,
          entries: pairs.map((pair) => `${pair.from} → ${pair.to}`),
          ops: pairs.map((pair) => ({ from: pair.from, to: pair.to })),
        },
  };
}

export interface HashEntry {
  path: string;
  hash: string;
}

/** SHA-256 for a specific set of paths — run only when duplicates are requested. */
export async function computeHashes(paths: string[]): Promise<HashEntry[]> {
  if (paths.length === 0) return [];
  if (isTauri()) {
    return invokeTauri<HashEntry[]>("compute_hashes", { paths });
  }
  await wait(160);
  return paths
    .map((path) => {
      const mock = MOCK_FILES.find((file) => file.path === path);
      return mock?.hash ? { path, hash: mock.hash } : null;
    })
    .filter((entry): entry is HashEntry => entry !== null);
}

export interface Signature {
  path: string;
  hash: string;
}

/** Perceptual dHash for images — powers "visually similar" detection. */
export async function imageSignatures(paths: string[]): Promise<Signature[]> {
  if (paths.length === 0) return [];
  if (isTauri()) {
    return invokeTauri<Signature[]>("image_signatures", { paths });
  }
  await wait(200);
  // Deterministic fake signatures for the demo so similar tiles cluster.
  return paths.map((path) => {
    const name = path.split("\\").pop() ?? path;
    let h = 0xcbf29ce484222325n;
    for (const char of name.toLowerCase().replace(/[^a-z]/g, "").slice(0, 6)) {
      h = (h ^ BigInt(char.charCodeAt(0))) * 1099511628211n;
    }
    return { path, hash: (h & 0xffffffffffffffffn).toString(16).padStart(16, "0") };
  });
}

/* ------------------------------------------------------------------ */
/* Arrange                                                             */
/* ------------------------------------------------------------------ */

export interface ArrangeOutcome {
  action: ArrangeAction;
  performed: number;
  failures: number;
  entries: string[];
  undo: UndoRecord | null;
}

export interface FolderMoveOp {
  /** Folder to move, relative to the root. */
  from: string;
  /** New parent, relative to the root (`""` = top level). */
  to: string;
}

export interface FolderOutcome {
  performed: number;
  failures: number;
  entries: string[];
  undo: UndoRecord | null;
}

/** Applies the folder plan (`folders.ts`). Dry run returns the same shape. */
export async function executeFolderMoves(
  root: string,
  moves: FolderMoveOp[],
  dryRun: boolean,
): Promise<FolderOutcome> {
  if (isTauri()) {
    return invokeTauri<FolderOutcome>("move_folders", { root, moves, dryRun });
  }
  await wait(dryRun ? 100 : 360);
  const usable = moves.filter((move) => move.from && move.from !== move.to);
  return {
    performed: dryRun ? 0 : usable.length,
    failures: 0,
    entries: usable.map((move) => `${move.from}  →  ${move.to || "(root)"}\\`),
    undo:
      dryRun || usable.length === 0
        ? null
        : {
            id: uid("undo"),
            kind: "arrange",
            label: `Moved ${usable.length} folder${usable.length === 1 ? "" : "s"}`,
            entries: usable.map((move) => `${move.to}\\${move.from.split("/").pop()}  ⟵  ${move.from}`),
            ops: usable.map((move) => ({
              from: `${root.replace(/[\\/]+$/, "")}\\${move.from.replace(/\//g, "\\")}`,
              to: `${root.replace(/[\\/]+$/, "")}\\${move.to.replace(/\//g, "\\")}\\${move.from.split("/").pop()}`,
            })),
          },
  };
}

export async function executeArrange(
  items: ArrangeItem[],
  action: ArrangeAction,
  dryRun: boolean,
  root: string,
): Promise<ArrangeOutcome> {
  if (isTauri()) {
    return invokeTauri<ArrangeOutcome>("execute_arrange", { items, action, dryRun, root });
  }
  await wait(dryRun ? 120 : 480);
  const usable = items.filter((i) => i.status === "ok");
  return {
    action,
    performed: dryRun ? 0 : usable.length,
    failures: items.length - usable.length,
    entries: usable.map((i) => `${i.file.name}  →  ${i.targetFolder}\\`),
    undo:
      dryRun || usable.length === 0
        ? null
        : {
            id: uid("undo"),
            kind: "arrange",
            label: `${action === "move" ? "Moved" : "Copied"} ${usable.length} file${usable.length === 1 ? "" : "s"}`,
            entries: usable.map((i) => `${i.targetFolder}\\${i.file.name}  ⟵  ${i.file.name}`),
            ops: usable.map((i) => ({
              from: i.file.path,
              to: `${root.replace(/[\\/]+$/, "")}\\${i.targetFolder}\\${i.file.name}`,
            })),
          },
  };
}

/* ------------------------------------------------------------------ */
/* Duplicates                                                          */
/* ------------------------------------------------------------------ */

export interface DeleteOutcome {
  deleted: number;
  freed: number;
  failures: number;
  undo: UndoRecord | null;
}

export async function deleteDuplicates(paths: string[], totalBytes: number, toRecycleBin = true): Promise<DeleteOutcome> {
  if (isTauri()) {
    return invokeTauri<DeleteOutcome>("delete_duplicates", { paths, toRecycleBin });
  }
  await wait(340);
  const names = paths.map((p) => p.split("\\").pop() ?? p);
  return {
    deleted: paths.length,
    freed: totalBytes,
    failures: 0,
    undo:
      paths.length === 0
        ? null
        : {
            id: uid("undo"),
            kind: "duplicate",
            label: `Recycled ${paths.length} duplicate${paths.length === 1 ? "" : "s"} (${humanBytes(totalBytes)})`,
            entries: names,
            ops: [],
          },
  };
}

/* ------------------------------------------------------------------ */
/* Rename                                                              */
/* ------------------------------------------------------------------ */

export interface RenameOutcome {
  renamed: number;
  failures: number;
  undo: UndoRecord | null;
  errors: string[];
}

export async function commitRename(rows: RenameRow[], dryRun: boolean): Promise<RenameOutcome> {
  const ready = rows.filter((r) => r.changed && !r.conflict && !r.error);
  if (isTauri()) {
    return invokeTauri<RenameOutcome>("rename_files", {
      pairs: ready.map((r) => ({ from: r.file.path, to: r.nextName })),
      dryRun,
    });
  }
  await wait(dryRun ? 100 : 420);
  return {
    renamed: dryRun ? 0 : ready.length,
    failures: rows.length - ready.length,
    errors: rows.filter((r) => r.conflict).map((r) => `${r.file.name}: name already taken`),
    undo:
      dryRun || ready.length === 0
        ? null
        : {
            id: uid("undo"),
            kind: "rename",
            label: `Renamed ${ready.length} file${ready.length === 1 ? "" : "s"}`,
            entries: ready.map((r) => `${r.file.name}  →  ${r.nextName}`),
            ops: ready.map((r) => ({
              from: r.file.path,
              to: r.file.path.replace(/[^\\]+$/, r.nextName),
            })),
          },
  };
}

/* ------------------------------------------------------------------ */
/* Folder styles                                                       */
/* ------------------------------------------------------------------ */

export interface StyleOutcome {
  steps: StyleStep[];
  undo: UndoRecord | null;
  iconPath?: string;
}

export async function applyFolderStyle(style: FolderStyle, root: string, dryRun: boolean): Promise<StyleOutcome> {
  if (isTauri()) {
    return invokeTauri<StyleOutcome>("apply_folder_style", { style, root, dryRun });
  }
  await wait(dryRun ? 120 : 380);
  return {
    steps: styleSteps(style, root),
    iconPath: `${root}\\${style.folder}\\desktop.ini`,
    undo: dryRun
      ? null
      : {
          id: uid("undo"),
          kind: "style",
          label: `Styled ${style.folder}`,
          entries: [`remove ${root}${style.folder}\\desktop.ini`, `attrib -r "${root}${style.folder}"`],
          ops: [],
        },
  };
}

export async function resetFolderStyle(root: string, folder: string, path?: string): Promise<StyleStep[]> {
  if (isTauri()) {
    return invokeTauri<StyleStep[]>("reset_folder_style", { root, folder, path: path ?? null });
  }
  await wait(220);
  return [
    { command: `remove ${root}${folder}\\desktop.ini`, ok: true, detail: "desktop.ini deleted" },
    { command: `attrib -r "${root}${folder}"`, ok: true, detail: "Folder no longer read-only" },
    { command: "ie4uinit.exe -show", ok: true, detail: "Icon cache flushed" },
  ];
}

/**
 * Hides (or shows) an existing desktop.ini without touching the icon, so the
 * switch in the Styles tab acts on folders that are already styled.
 */
export async function toggleDesktopIni(folderPath: string, hide: boolean): Promise<StyleStep> {
  if (isTauri()) {
    return invokeTauri<StyleStep>("toggle_desktop_ini", { folder: folderPath, hide });
  }
  await wait(160);
  return {
    command: `attrib ${hide ? "+s +h" : "-s -h"} "${folderPath}\\desktop.ini"`,
    ok: true,
    detail: hide ? "desktop.ini hidden (demo)" : "desktop.ini visible (demo)",
  };
}

export async function refreshShell(): Promise<StyleStep> {
  if (isTauri()) {
    return invokeTauri<StyleStep>("refresh_shell");
  }
  await wait(160);
  return { command: "ie4uinit.exe -show", ok: true, detail: "Explorer icon cache flushed" };
}

/* ------------------------------------------------------------------ */
/* Undo                                                                */
/* ------------------------------------------------------------------ */

export interface RevertOutcome {
  reverted: number;
  failures: number;
}

export async function revertFiles(ops: UndoOp[]): Promise<RevertOutcome> {
  if (ops.length === 0) return { reverted: 0, failures: 0 };
  if (isTauri()) {
    return invokeTauri<RevertOutcome>("revert_files", { ops });
  }
  await wait(240);
  return { reverted: ops.length, failures: 0 };
}

/* ------------------------------------------------------------------ */
/* Shell helpers                                                       */
/* ------------------------------------------------------------------ */

export async function pickFolder(title = "Choose a folder to arrange"): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({ directory: true, multiple: false, title });
    return typeof picked === "string" ? picked : null;
  } catch {
    return null;
  }
}

export async function revealInExplorer(path: string): Promise<void> {
  if (!isTauri()) return;
  try {
    await invokeTauri<void>("reveal_in_explorer", { path });
  } catch {
    /* best effort */
  }
}

/** Saves an exported plan (CSV/JSON) — native save dialog, or a download in the browser. */
export async function saveTextFile(defaultName: string, contents: string, extension = "csv"): Promise<boolean> {
  if (isTauri()) {
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const target = await save({
        title: "Save report",
        defaultPath: defaultName,
        filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
      });
      if (!target) return false;
      await invokeTauri<void>("write_text_file", { path: target, contents });
      return true;
    } catch {
      return false;
    }
  }
  const blob = new Blob([contents], { type: extension === "csv" ? "text/csv" : "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = defaultName;
  link.click();
  URL.revokeObjectURL(url);
  return true;
}
