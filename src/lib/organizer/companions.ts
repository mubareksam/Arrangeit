/**
 * Files that only work together.
 *
 * Sorting by "what kind of file is this" is blind to one important fact: a
 * program is not a single file. `tool.exe` needs the `.dll`, `.pak` and
 * `.runtimeconfig.json` beside it; a compiler leaves `.obj`, `.pdb` and `.ilk`
 * next to the binary; a RAW photo carries its `.xmp` sidecar; a split archive is
 * useless without its `.z01` parts; a `.pyc` only belongs to its `.py`.
 *
 * Moving those apart can literally break the program — the exe keeps running
 * only while its dependencies sit in the same folder. This module finds those
 * bundles (by file-name family, not by extension) and lets the planner pin the
 * whole bundle to one folder, with the runnable — not the biggest file — acting
 * as the anchor everything follows.
 */

import type { AppFile } from "./types";

/* ------------------------------------------------------------------ */
/* Extension families                                                  */
/* ------------------------------------------------------------------ */

/** Double-clicked to run. */
export const RUNNABLE_EXTS = ["exe", "com", "scr", "jar", "war", "apk", "app", "elf", "hex", "swf", "xll"];

/** Loaded at run time and required to start. */
export const DEPENDENCY_EXTS = [
  "dll",
  "ocx",
  "so",
  "dylib",
  "pyd",
  "wasm",
  "node",
  "tlb",
  "pak",
  "pck",
  "unity3d",
  "bundle",
  "ress",
  "resources",
  "assets",
  "bin",
];

/** Written by a compiler or build tool. */
export const BUILD_EXTS = [
  "obj",
  "o",
  "pdb",
  "ilk",
  "exp",
  "lib",
  "a",
  "class",
  "pyc",
  "pyo",
  "d",
  "tlog",
  "pch",
  "ipch",
  "idb",
  "gch",
  "lo",
  "la",
  "map",
  "res",
  "rsrc",
  "xbf",
  "winmd",
];

/**
 * Settings a program reads at start-up. Only pinned when the file with the same
 * name is a runnable (`game.exe` + `game.ini`), never on their own.
 */
const SETTINGS = new Set(["ini", "cfg", "conf", "json", "xml", "yml", "yaml", "dat", "log"]);

/** Metadata that belongs to a sibling file (photo edits, Unity import data…). */
export const SIDECAR_EXTS = ["xmp", "aae", "meta", "asd", "peak", "sfk", "reapeaks", "pp3", "dop", "on1", "blend1", "bak", "orig"];

/** Everything that lives in a "Programs & Builds" folder. */
export const PROGRAM_EXTS = [...RUNNABLE_EXTS, ...DEPENDENCY_EXTS, ...BUILD_EXTS];

/** Languages whose output can be pinned back onto the source. */
export const SOURCE_EXTS = [
  "c",
  "cc",
  "cpp",
  "cxx",
  "h",
  "hpp",
  "cs",
  "java",
  "py",
  "go",
  "rs",
  "ts",
  "tsx",
  "js",
  "jsx",
  "kt",
  "swift",
  "rb",
  "php",
  "lua",
  "sh",
  "ps1",
  "bat",
  "cmd",
  "ino",
  "dart",
  "scala",
  "pl",
  "r",
];

const RUNNABLE = new Set(RUNNABLE_EXTS);
const DEPENDENCY = new Set(DEPENDENCY_EXTS);
const BUILD = new Set(BUILD_EXTS);
const SIDECAR = new Set(SIDECAR_EXTS);
const SOURCE = new Set(SOURCE_EXTS);

/** `.z01`, `.r00`, `.001` — split-archive volumes. */
const VOLUME_EXT = /^(z\d{2}|r\d{2}|\d{2,3})$/;

/** `App.runtimeconfig.json`, `App.deps.json`, `App.dll.config`. */
const CONFIG_SATELLITE = /\.(runtimeconfig(\.dev)?|deps)\.json$|\.(dll|exe)\.config$/i;

export const PROGRAM_LEAF = "Programs & Builds";

/** True for anything that has to live beside a program to make it run. */
export function isProgramArtifact(file: AppFile): boolean {
  return (
    RUNNABLE.has(file.ext) ||
    DEPENDENCY.has(file.ext) ||
    BUILD.has(file.ext) ||
    CONFIG_SATELLITE.test(file.name)
  );
}

export function isRunnable(file: AppFile): boolean {
  return RUNNABLE.has(file.ext);
}

export function isSourceFile(file: AppFile): boolean {
  return SOURCE.has(file.ext);
}

function isVolume(file: AppFile): boolean {
  return VOLUME_EXT.test(file.ext);
}

/* ------------------------------------------------------------------ */
/* Name families                                                       */
/* ------------------------------------------------------------------ */

/**
 * The name a bundle shares: `App.exe`, `App.dll`, `App.runtimeconfig.json` and
 * `App.pdb` all collapse to `app`; `photo.CR3.xmp` collapses to `photo`.
 */
export function familyKey(file: AppFile): string {
  let name = file.name.toLowerCase();
  // Assemble the satellites onto the executable they belong to.
  name = name.replace(/\.(runtimeconfig(\.dev)?|deps)\.json$/, "");
  name = name.replace(/\.(dll|exe|config)\.config$/, "");
  // `backup.part1.rar` → `backup.rar`.
  name = name.replace(/\.part\d+(?=\.[^.]+$)/, "");
  // Sidecars wrap the real extension: `Track.wav.reapeaks` → `Track.wav`.
  name = name.replace(/\.(reapeaks|peak|sfk|xmp|aae|meta|asd|pp3|dop|on1|blend1|bak|orig)$/, "");
  const cut = name.lastIndexOf(".");
  return (cut > 0 ? name.slice(0, cut) : name).trim();
}

/* ------------------------------------------------------------------ */
/* Bundles                                                             */
/* ------------------------------------------------------------------ */

export type LinkKind = "runtime" | "build" | "generated" | "sidecar" | "archive";

export interface CompanionLink {
  /** Stable id derived from the anchor file. */
  id: string;
  kind: LinkKind;
  /** The file whose folder the rest follow. */
  anchor: string;
  anchorName: string;
  /** Anchor first, then the followers. */
  members: string[];
  memberNames: string[];
  /** Short label for the UI: `tool.exe + 3 files`. */
  label: string;
  /** Why they belong together: `runs with tool.exe`. */
  reason: string;
  /** True when the bundle contains something you can launch. */
  runnable: boolean;
}

export interface CompanionIndex {
  links: CompanionLink[];
  /** file id → the bundle it belongs to (absent when the file stands alone). */
  byFile: Map<string, CompanionLink>;
}

const KIND_REASON: Record<LinkKind, (anchor: string) => string> = {
  runtime: (anchor) => `runs with ${anchor}`,
  build: (anchor) => `build output of ${anchor}`,
  generated: (anchor) => `generated from ${anchor}`,
  sidecar: (anchor) => `sidecar of ${anchor}`,
  archive: (anchor) => `part of ${anchor}`,
};

/** Highest priority wins the anchor slot: the thing you double-click. */
const ANCHOR_WEIGHT: Record<LinkKind, number> = {
  runtime: 100,
  archive: 70,
  generated: 60,
  build: 30,
  sidecar: 5,
};

function kindOf(file: AppFile): LinkKind {
  if (RUNNABLE.has(file.ext) || DEPENDENCY.has(file.ext)) return "runtime";
  if (isVolume(file)) return "archive";
  if (SIDECAR.has(file.ext)) return "sidecar";
  if (SOURCE.has(file.ext)) return "generated";
  return "build";
}

class Union {
  private parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }
  find(index: number): number {
    let root = index;
    while (this.parent[root] !== root) root = this.parent[root];
    while (this.parent[index] !== root) {
      const next = this.parent[index];
      this.parent[index] = root;
      index = next;
    }
    return root;
  }
  join(a: number, b: number): void {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent[rootB] = rootA;
  }
}

/**
 * Finds every bundle in a file set. Pure; safe to call on every keystroke.
 */
export function findCompanions(files: AppFile[]): CompanionIndex {
  const index = new Map<string, number>();
  files.forEach((file, position) => index.set(file.id, position));
  const dsu = new Union(files.length);

  /* 1. Files that share a name family and are build/runtime artifacts. */

  const families = new Map<string, number[]>();
  files.forEach((file, position) => {
    if (!file.ext) return;
    const key = familyKey(file);
    if (!key) return;
    const bucket = families.get(key) ?? [];
    bucket.push(position);
    families.set(key, bucket);
  });

  for (const positions of families.values()) {
    if (positions.length < 2) continue;
    const artifacts = positions.filter((position) => {
      const file = files[position];
      return RUNNABLE.has(file.ext) || DEPENDENCY.has(file.ext) || BUILD.has(file.ext) || isVolume(file);
    });

    // Two artifacts sharing a name are one bundle: tool.exe + tool.pdb.
    if (artifacts.length >= 2) {
      for (let i = 1; i < artifacts.length; i += 1) dsu.join(artifacts[0], artifacts[i]);
    } else if (artifacts.length === 1) {
      // A lone `.pyc` / `.class` belongs to its source file, not to a build dir.
      const only = files[artifacts[0]];
      if (BUILD.has(only.ext)) {
        const source = positions.find((position) => SOURCE.has(files[position].ext));
        if (source !== undefined) dsu.join(source, artifacts[0]);
      }
    }

    // Sidecars and split-archive volumes always follow a real sibling.
    for (const position of positions) {
      const file = files[position];
      const follower = SIDECAR.has(file.ext) || isVolume(file) || CONFIG_SATELLITE.test(file.name);
      if (!follower) continue;
      const host = positions.find((candidate) => candidate !== position && !SIDECAR.has(files[candidate].ext));
      if (host !== undefined) dsu.join(host, position);
    }

    // A settings file named like the program is that program's settings
    // (`game.exe` + `game.ini`), so it starts in the same folder.
    const host = positions.find((position) => RUNNABLE.has(files[position].ext));
    if (host !== undefined) {
      for (const position of positions) {
        const file = files[position];
        if (position === host || !SETTINGS.has(file.ext)) continue;
        dsu.join(host, position);
      }
    }
  }

  /* 2. Loose run-time parts: a .dll that shares no stem with the exe. */

  const looseDeps = files
    .map((file, position) => ({ file, position }))
    .filter(({ file, position }) => DEPENDENCY.has(file.ext) && dsu.find(position) === position);

  // Components that already contain a runnable — a .dll belongs to one of them.
  const runnableRoots = new Map<number, number>();
  files.forEach((file, position) => {
    if (!RUNNABLE.has(file.ext)) return;
    const root = dsu.find(position);
    if (!runnableRoots.has(root)) runnableRoots.set(root, position);
  });

  // A stray library (SDL2.dll next to main.exe) joins the program it serves,
  // but only while there is exactly one program to serve. With several programs
  // — a bin/ folder, a Downloads folder of installers — the libraries are
  // shared, so they travel as their own bundle and each program keeps its
  // identity (an installer stays an installer).
  if (looseDeps.length > 0) {
    if (runnableRoots.size === 1) {
      const host = [...runnableRoots.values()][0];
      for (const { position } of looseDeps) dsu.join(host, position);
    } else if (runnableRoots.size > 1) {
      const first = looseDeps[0];
      for (const { position } of looseDeps.slice(1)) dsu.join(first.position, position);
    }
  }

  /* 3. Turn the components into links. */

  const byRoot = new Map<number, number[]>();
  files.forEach((_file, position) => {
    const root = dsu.find(position);
    const bucket = byRoot.get(root) ?? [];
    bucket.push(position);
    byRoot.set(root, bucket);
  });

  const links: CompanionLink[] = [];
  for (const positions of byRoot.values()) {
    if (positions.length < 2) continue;
    const members = positions.map((position) => files[position]);
    // A bundle must contain something with a dependency: a program file, a
    // sidecar or an archive volume. Two unrelated documents (report.pdf and
    // report.docx) are not a bundle just because the names match.
    if (!members.some((file) => isProgramArtifact(file) || SIDECAR.has(file.ext) || isVolume(file))) continue;

    const sorted = [...members].sort((a, b) => {
      const weight = ANCHOR_WEIGHT[kindOf(b)] - ANCHOR_WEIGHT[kindOf(a)];
      if (weight !== 0) return weight;
      // The first volume must never anchor its own archive.
      if (isVolume(a) !== isVolume(b)) return isVolume(a) ? 1 : -1;
      if (RUNNABLE.has(b.ext) !== RUNNABLE.has(a.ext)) return RUNNABLE.has(b.ext) ? 1 : -1;
      return a.name.length - b.name.length || a.name.localeCompare(b.name);
    });
    const anchor = sorted[0];
    const kind = bundleKind(members, anchor);
    const runnable = members.some(isRunnable);
    const reason =
      kind === "runtime" && !runnable ? `runtime files · ${anchor.name}` : KIND_REASON[kind](anchor.name);
    links.push({
      id: `${kind}:${anchor.id}`,
      kind,
      anchor: anchor.id,
      anchorName: anchor.name,
      members: sorted.map((file) => file.id),
      memberNames: sorted.map((file) => file.name),
      label: `${anchor.name}${sorted.length > 1 ? ` + ${sorted.length - 1}` : ""}`,
      reason,
      runnable,
    });
  }

  links.sort((a, b) => b.members.length - a.members.length || a.anchorName.localeCompare(b.anchorName));
  const byFile = new Map<string, CompanionLink>();
  for (const link of links) for (const id of link.members) byFile.set(id, link);
  return { links, byFile };
}

/** What the bundle *is*, judged by its strongest member and by its anchor. */
function bundleKind(members: AppFile[], anchor: AppFile): LinkKind {
  if (members.some((file) => RUNNABLE.has(file.ext) || DEPENDENCY.has(file.ext))) return "runtime";
  if (members.some(isVolume)) return "archive";
  if (SOURCE.has(anchor.ext)) return "generated";
  if (members.some((file) => SIDECAR.has(file.ext)) && !members.some((file) => BUILD.has(file.ext))) return "sidecar";
  return "build";
}

/* ------------------------------------------------------------------ */
/* Plan fix-up                                                         */
/* ------------------------------------------------------------------ */

export interface CompanionApplication {
  link: CompanionLink;
  /** How many members were re-targeted to follow the anchor. */
  moved: number;
  /** Members whose planned folder was already the anchor's folder. */
  together: number;
}

/**
 * Rewrites a plan so every bundle lands in a single folder: the anchor's.
 *
 * `onFollow` lets the caller explain the move (`kept with tool.exe · .pdb build
 * output`) instead of silently changing the destination.
 */
export function applyCompanions(
  folders: Map<string, string>,
  index: CompanionIndex,
  onFollow?: (fileId: string, link: CompanionLink) => void,
): CompanionApplication[] {
  const applied: CompanionApplication[] = [];
  for (const link of index.links) {
    const target = folders.get(link.anchor);
    if (target === undefined) continue;
    let moved = 0;
    let together = 0;
    for (const id of link.members) {
      if (id === link.anchor) continue;
      if (folders.get(id) === target) {
        together += 1;
        continue;
      }
      folders.set(id, target);
      moved += 1;
      onFollow?.(id, link);
    }
    applied.push({ link, moved, together });
  }
  return applied;
}
