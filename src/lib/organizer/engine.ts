/**
 * Pure, dependency-free planning engine.
 *
 * Nothing in this file touches the filesystem — every function takes a list of
 * `AppFile`s and returns a *plan*. The Rust side executes the plan; the browser
 * demo renders it. That split is what makes dry-run, undo and instant previews
 * cheap (no per-file round trips, no I/O on the hot path).
 */

import {
  ALL_EXTENSIONS,
  DEFAULT_SIZE_RANGES,
  DEFAULT_SMART_OPTIONS,
  KIND_CONFIG,
  STYLE_PRESETS,
  type AppFile,
  type ArrangeItem,
  type ArrangeRule,
  type ArrangeSummaryRow,
  type DateGranularity,
  type DuplicateGroup,
  type DuplicateOptions,
  type FileKind,
  type FolderRenameRow,
  type FolderStyle,
  type Insight,
  type RenameOptions,
  type RenameRow,
  type SizeRange,
  type StylePreset,
  type StyleStep,
} from "./types";
import { structurePlan } from "./structures";
import {
  buildTree,
  duplicateFolders,
  reconcileFolders,
  relFolder,
  type FolderTree,
  type MergeNote,
  type ReuseNote,
} from "./tree";
import { housePathFor, type HouseShape } from "./house";
import { protectionOf } from "./protected";
import { findProtection, protectionReason } from "./protections";
import { detectNamingIssues } from "./naming";
import type { ProtectionEntry } from "./settings";
import { categoryFolder, classify as classifyFile } from "./taxonomy";
import { smartPlan } from "./smart";

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

let seq = 0;
export const uid = (prefix = "id") => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function stemOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return name;
  return name.slice(0, dot);
}

export function classify(name: string): FileKind {
  return ALL_EXTENSIONS[extOf(name)] ?? "other";
}

const UNITS = ["B", "KB", "MB", "GB", "TB"];

export function humanBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 100 || unit === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const date = d.toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "2-digit" });
  if (!withTime) return date;
  return `${date} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
}

export function humanDuration(seconds?: number): string {
  if (!seconds || seconds <= 0) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/** Windows forbids `<>:"/\|?*` and trailing dots/spaces in file names. */
export function sanitizeName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "").replace(/[. ]+$/g, "").trim();
}

/* ------------------------------------------------------------------ */
/* String similarity                                                   */
/* ------------------------------------------------------------------ */

/**
 * Bigram sets are memoised because duplicate detection and name clustering
 * compare the *same* stems thousands of times. Rebuilding them every call was
 * most of the cost of the old quadratic scan. The cache is bounded so a huge
 * folder cannot grow it without limit.
 */
const BIGRAM_CACHE = new Map<string, Set<string>>();
const BIGRAM_CACHE_MAX = 40_000;

function bigrams(value: string): Set<string> {
  const cached = BIGRAM_CACHE.get(value);
  if (cached) return cached;
  const out = new Set<string>();
  const clean = value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (let i = 0; i < clean.length - 1; i += 1) out.add(clean.slice(i, i + 2));
  if (BIGRAM_CACHE.size >= BIGRAM_CACHE_MAX) BIGRAM_CACHE.clear();
  BIGRAM_CACHE.set(value, out);
  return out;
}

/**
 * Keys that can make two stems plausible matches: shared words and a shared
 * 4-character prefix. Used to block before the quadratic comparisons — files
 * that share no key can never score high enough to matter.
 */
function stemKeys(stem: string): string[] {
  const keys: string[] = [];
  let count = 0;
  for (const word of stem.split(/\s+/)) {
    if (word.length < 3) continue;
    keys.push(`w:${word}`);
    count += 1;
    if (count >= 3) break;
  }
  if (stem.length >= 4) keys.push(`p:${stem.slice(0, 4)}`);
  return keys;
}

/**
 * Sørensen–Dice coefficient over character bigrams, 0–100.
 * Mirrors the `strsim` similarity used on the Rust side so the browser demo and
 * the native scan agree on which files cluster together.
 */
export function similarity(a: string, b: string): number {
  const A = bigrams(a);
  const B = bigrams(b);
  if (A.size === 0 || B.size === 0) return a.toLowerCase() === b.toLowerCase() ? 100 : 0;
  let overlap = 0;
  for (const g of A) if (B.has(g)) overlap += 1;
  return Math.round((200 * overlap) / (A.size + B.size));
}

/** Strips copy suffixes and track numbers so `song (1).mp3` ≈ `song.mp3`. */
export function normalizeStem(name: string): string {
  return stemOf(name)
    .toLowerCase()
    .replace(/\((?:copy|copie|\d+)\)/g, " ")
    .replace(/\[(?:copy|copie|\d+)\]/g, " ")
    // "song copy 2", "song - copy", "song_final_v3" all collapse to "song".
    .replace(/\b(copy|copie|final|export|edit|master)\b\s*\d*$/g, " ")
    .replace(/\bcopy\b/g, " ")
    .replace(/[\s._-]v\d+$/g, " ")
    .replace(/(?:[\s._-]\d{1,2}){1,2}$/g, " ")
    .replace(/^\s*\d{1,3}[\s._-]+/, " ")
    .replace(/[\s._-]+/g, " ")
    .trim();
}

/* ------------------------------------------------------------------ */
/* Buckets                                                             */
/* ------------------------------------------------------------------ */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dateBucket(iso: string, granularity: DateGranularity): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown date";
  const yyyy = d.getFullYear();
  const mm = `${d.getMonth() + 1}`.padStart(2, "0");
  if (granularity === "year") return `${yyyy}`;
  if (granularity === "month") return `${yyyy}-${mm} ${MONTHS[d.getMonth()]}`;
  return `${yyyy}-${mm}-${`${d.getDate()}`.padStart(2, "0")}`;
}

export function sizeBucket(bytes: number, ranges: SizeRange[] = DEFAULT_SIZE_RANGES): string {
  const hit = ranges.find((r) => bytes >= r.min && (r.max === null || bytes < r.max));
  return hit ? hit.label.replace(/\s{2,}/g, " ") : "Uncategorised";
}

const NAME_BUCKETS: { label: string; test: (c: string) => boolean }[] = [
  { label: "0–9", test: (c) => /[0-9]/.test(c) },
  { label: "A–F", test: (c) => /[a-f]/i.test(c) },
  { label: "G–L", test: (c) => /[g-l]/i.test(c) },
  { label: "M–R", test: (c) => /[m-r]/i.test(c) },
  { label: "S–Z", test: (c) => /[s-z]/i.test(c) },
];

export function nameBucket(name: string): string {
  const first = normalizeStem(name).charAt(0);
  if (!first) return "Other";
  return NAME_BUCKETS.find((b) => b.test(first))?.label ?? "Other";
}

export function extBucket(name: string): string {
  const ext = extOf(name);
  return ext ? ext.toUpperCase() : "No extension";
}

/**
 * Greedy clustering: files whose stems score at or above `threshold` land in the
 * same bucket, named after the first member's dominant token.
 */
/**
 * Groups files whose names look alike. Used by the "similar names" rule and by
 * the insights panel, i.e. on every folder worth analysing.
 *
 * This used to compare each file against *every* file already in every bucket —
 * quadratic, and the reason a 2 000-file folder froze the window for nine
 * seconds. It now blocks first: a file only has to be compared with buckets that
 * share a word or a prefix with it, and with at most a handful of representatives
 * per bucket. Same clusters on real folders, linear-ish work on any folder.
 */
export function similarityBuckets(files: AppFile[], threshold: number): Map<string, AppFile[]> {
  // How many representatives of a bucket a newcomer is compared with, and how
  // many buckets it may look at. Both are safety valves: on real folders the
  // blocking below means a file meets only a handful of candidates.
  const MAX_REPS = 2;
  const MAX_BUCKETS = 16;
  const MAX_LIST = 24;

  const buckets: { files: AppFile[]; reps: string[] }[] = [];
  const index = new Map<string, number[]>();

  // The same stem is compared again and again — once per bucket it is offered
  // to — so the bigram sets are built once and reused, and a pair that is
  // already too far behind on overlap is abandoned mid-loop instead of counted
  // to the end. Both are invisible in the result and worth ~2× at 20 000 files.
  const gramCache = new Map<string, Set<string>>();
  const gramsOf = (stem: string): Set<string> => {
    const cached = gramCache.get(stem);
    if (cached) return cached;
    const made = bigrams(stem);
    gramCache.set(stem, made);
    return made;
  };
  const scoreStem = (a: string, b: string): number => {
    const A = gramsOf(a);
    const B = gramsOf(b);
    if (A.size === 0 || B.size === 0) return a === b ? 100 : 0;
    const small = Math.min(A.size, B.size);
    const large = Math.max(A.size, B.size);
    // Dice cannot reach the threshold when the lengths are this far apart.
    if (small * 2 < large) return 0;
    const total = A.size + B.size;
    const need = Math.ceil((threshold / 200) * total);
    let overlap = 0;
    let remaining = A.size;
    for (const gram of A) {
      remaining -= 1;
      if (B.has(gram)) overlap += 1;
      else if (overlap + remaining < need) return 0;
    }
    const value = Math.round((200 * overlap) / total);
    return value >= threshold ? value : 0;
  };

  const remember = (key: string, bucket: number): void => {
    const list = index.get(key);
    if (!list) {
      index.set(key, [bucket]);
      return;
    }
    if (list.length < MAX_LIST) list.push(bucket);
  };

  for (const file of files) {
    const stem = normalizeStem(file.name);
    const keys = stemKeys(stem);

    let chosen = -1;
    let best = -1;
    let looked = 0;
    search: for (const key of keys) {
      const list = index.get(key);
      if (!list) continue;
      for (const bucketIndex of list) {
        if (looked >= MAX_BUCKETS) break search;
        looked += 1;
        let score = 0;
        for (const rep of buckets[bucketIndex].reps) score = Math.max(score, scoreStem(stem, rep));
        if (score >= threshold && score > best) {
          best = score;
          chosen = bucketIndex;
        }
        // Nothing beats "this is the same name" — stop looking once we see it.
        if (best >= 95) break search;
      }
    }

    if (chosen >= 0) {
      buckets[chosen].files.push(file);
      if (buckets[chosen].reps.length < MAX_REPS) buckets[chosen].reps.push(stem);
      continue;
    }

    const bucketIndex = buckets.length;
    buckets.push({ files: [file], reps: [stem] });
    for (const key of keys) remember(key, bucketIndex);
  }

  const out = new Map<string, AppFile[]>();
  const used = new Set<string>();
  const counts = new Map<string, number>();
  for (const bucket of buckets) {
    const seed = bucket.reps[0] ?? bucket.files[0].name;
    const label = seed.split(" ").slice(0, 2).join(" ") || bucket.files[0].name;
    const base = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;

    // A folder where thousands of files share a stem (a camera roll, a download
    // dump) produces thousands of buckets with the same label, and the obvious
    // "keep trying n = 2, 3, 4 …" loop is quadratic in exactly that case — it
    // alone was several hundred milliseconds at 20 000 files. A counter per base
    // name makes it one map lookup, with a bounded retry for the rare collision
    // between two different base names.
    const key = base.toLowerCase();
    let n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    let candidate = n === 1 ? base : `${base} (${n})`;
    for (let guard = 0; guard < 512 && used.has(candidate.toLowerCase()); guard += 1) {
      n += 1;
      counts.set(key, n);
      candidate = `${base} (${n})`;
    }
    used.add(candidate.toLowerCase());
    out.set(candidate, bucket.files);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Arrange                                                             */
/* ------------------------------------------------------------------ */

const byName = (a: AppFile, b: AppFile) => a.name.localeCompare(b.name, undefined, { numeric: true });

export function bucketFor(file: AppFile, rule: ArrangeRule): string {
  switch (rule.mode) {
    case "date":
      return dateBucket(file.modified, rule.dateGranularity);
    case "type":
      // The taxonomy knows a .ttf is a font and a .blend is a 3D scene; a type
      // sort that parks those in "Other" while it knows better is just rude.
      return categoryFolder(classifyFile(file).category);
    case "size":
      return sizeBucket(file.size, rule.sizeRanges);
    case "ext":
      return extBucket(file.name);
    case "name":
      return nameBucket(file.name);
    case "similarity":
    default:
      return "Similar";
  }
}

/** The folder each file wants, before the disk gets a say. */
function rawFolders(files: AppFile[], rule: ArrangeRule): Map<string, string> {
  const raw = new Map<string, string>();

  if (rule.mode === "similarity") {
    const buckets = similarityBuckets(files, rule.similarityThreshold);
    for (const [label, group] of buckets) {
      // A lone file has nothing to be similar *to* — park it in one shared bucket
      // instead of creating a folder per file.
      const targetFolder = group.length > 1 ? `Similar · ${label}` : "Unmatched";
      for (const file of group) raw.set(file.id, targetFolder);
    }
  } else if (rule.mode === "profession") {
    const plan = structurePlan(files, rule.structureId);
    for (const file of files) raw.set(file.id, plan.folders.get(file.id) ?? "Other");
  } else if (rule.mode === "smart") {
    const plan = smartPlan(files, rule.smart ?? DEFAULT_SMART_OPTIONS);
    for (const file of files) raw.set(file.id, plan.folders.get(file.id) ?? "Other");
  } else {
    for (const file of files) raw.set(file.id, bucketFor(file, rule));
  }
  return raw;
}

export interface ArrangePlanOptions {
  /** The folders that already exist. Built from the files when omitted. */
  tree?: FolderTree;
  /** File into matching folders that already exist (default on). */
  reuse?: boolean;
  /** Consolidate folders that mean the same thing (default on). */
  merge?: boolean;
  /** Leave Windows / tool files where they are (default on). */
  protect?: boolean;
  /** Keep files inside a folder that already has subfolders (default on). */
  respectFolders?: boolean;
  /** How deep to look for a folder that already means the same thing (default 2). */
  maxDepth?: number;
  /**
   * The house that stands at the top of the root (`Organised`). When set, the
   * plan writes into it — `02_Images` becomes `Organised/Media/Images` — instead
   * of opening a new pile next to it.
   */
  house?: string;
  /** The shape of the house the files are written into (default: one root). */
  houseShape?: HouseShape;
  /**
   * v2.5 — the user's own protected folders. A file inside one is left where it
   * is and reported in `protectedFiles` with the reason the user typed.
   */
  protections?: ProtectionEntry[];
  /** v2.5 — inherit protections to subfolders (default on). */
  inheritProtections?: boolean;
  /** v2.5 — folders a template may create even when nothing lands in them. */
  forceFolders?: string[];
}

/** v2.5 — a folder the plan will actually create, and why it earned the right. */
export interface EarnedFolder {
  folder: string;
  /** Files that land in it or below it. */
  files: number;
  reason: string;
}

/** v2.5 — a folder the template asked for and the plan refuses to create. */
export interface SkippedFolder {
  folder: string;
  reason: string;
}

export interface ArrangePlan {
  items: ArrangeItem[];
  /** Files deliberately left alone. */
  protectedFiles: { file: AppFile; reason: string }[];
  /** Files left inside their own folder because that folder is a collection. */
  keptInFolders: { file: AppFile; folder: string }[];
  /** Planned folders that will write into an existing one. */
  reuse: ReuseNote[];
  /** Duplicate folders to consolidate. */
  merges: MergeNote[];
  /** Folders that do not exist yet. */
  created: string[];
  /** Folders that become empty after the move and can be removed. */
  prunable: string[];
  /** file id → the folder it will really be in. */
  folders: Map<string, string>;
  /** v2.5 — folders that earned a place because something lands in them. */
  earnedFolders: EarnedFolder[];
  /** v2.5 — folders the template wanted and the plan skipped. */
  skippedFolders: SkippedFolder[];
}

/**
 * Builds the complete move/copy plan *and* reconciles it with what is already on
 * disk: no duplicate folders, no second `Code`, no system file touched.
 *
 * Pure and idempotent, so the UI can rebuild it on every keystroke without
 * touching disk.
 */
export function arrangePlan(
  files: AppFile[],
  rule: ArrangeRule,
  basePath = "",
  options: ArrangePlanOptions = {},
): ArrangePlan {
  const root = basePath.replace(/[\\/]+$/, "");
  const protect = options.protect ?? true;
  const reuse = options.reuse ?? true;
  const merge = options.merge ?? true;

  /* ---- 1. leave the system alone ---------------------------------- */

  const respect = options.respectFolders ?? true;
  const tree = options.tree ?? buildTree(files, root);

  // Folders that already hold subfolders are collections, not loose files: a
  // `SFX/{typo,fx,booms}` library must not be pulled apart into root-level
  // buckets. The one exception is a duplicate folder this run is consolidating —
  // its files have to move for the merge to work.
  const collections = new Set<string>();
  const mergeSources = new Set<string>();
  if (respect) {
    for (const file of files) {
      const parts = relFolder(file.path, root).split("/").filter(Boolean);
      if (parts.length >= 2) collections.add(parts[0].toLowerCase());
    }
    for (const node of tree.nodes.values()) {
      if (node.depth >= 2) {
        const top = node.rel.split("/")[0];
        if (top) collections.add(top.toLowerCase());
      }
    }
    for (const group of duplicateFolders(tree)) {
      const ranked = [...group.nodes].sort((a, b) => b.files - a.files || a.name.length - b.name.length);
      for (const node of ranked.slice(1)) {
        const top = node.rel.split("/")[0];
        if (top) mergeSources.add(top.toLowerCase());
      }
    }
  }

  /* v2.5 — the user's own protections, matched on the absolute path. */
  const userEntries = (options.protections ?? []).filter((entry) => entry.source === "user");
  const inheritUser = options.inheritProtections ?? true;
  const userProtection = (path: string) => (userEntries.length ? findProtection(path, userEntries, inheritUser) : null);
  const absolute = (rel: string) => (root ? `${root}\\${rel.replace(/\//g, "\\")}` : rel);

  const movable: AppFile[] = [];
  const protectedFiles: { file: AppFile; reason: string }[] = [];
  const keptInFolders: { file: AppFile; folder: string }[] = [];
  for (const file of files) {
    const rel = relFolder(file.path, root);
    if (protect) {
      const mine = userProtection(file.path || absolute(rel));
      if (mine) {
        protectedFiles.push({ file, reason: protectionReason(mine, root) });
        continue;
      }
      const protection = protectionOf(file, rel);
      if (protection) {
        protectedFiles.push({ file, reason: protection.reason });
        continue;
      }
    }
    if (respect) {
      const top = rel.split("/")[0] ?? "";
      if (top && collections.has(top.toLowerCase()) && !mergeSources.has(top.toLowerCase())) {
        keptInFolders.push({ file, folder: top });
        continue;
      }
    }
    movable.push(file);
  }

  /* ---- 2. what each file wants ------------------------------------ */

  let raw = rawFolders(movable, rule);
  // `""` is a real answer here: the areas themselves stand at the top.
  if (options.house !== undefined) {
    const housed = new Map<string, string>();
    for (const [id, folder] of raw) housed.set(id, housePathFor(folder, options.house, options.houseShape));
    raw = housed;
  }

  /* ---- 3. what the disk already has ------------------------------- */

  const reconciled = reconcileFolders([...new Set(raw.values())], tree, {
    reuse,
    merge,
    maxDepth: options.maxDepth,
    isProtected: (rel) => Boolean(userProtection(absolute(rel))),
  });

  const folders = new Map<string, string>();
  for (const file of movable) folders.set(file.id, reconciled.folder(raw.get(file.id) ?? ""));

  /* ---- 4. items --------------------------------------------------- */

  const items: ArrangeItem[] = [];
  for (const file of movable) {
    const targetFolder = folders.get(file.id) ?? "";
    if (!targetFolder) continue;
    items.push({
      file,
      targetFolder,
      targetPath: `${root}\\${targetFolder.replace(/\//g, "\\")}\\${file.name}`,
      status: "ok",
    });
  }

  // Drop no-op moves: a file already sitting in its planned folder must not
  // create an empty folder just to be "moved" onto itself.
  const meaningful = items.filter((item) => item.file.path.toLowerCase() !== item.targetPath.toLowerCase());

  // Collision detection: two selected files landing on the same name+folder.
  const seen = new Map<string, number>();
  for (const item of meaningful) {
    const key = `${item.targetFolder}\\${item.file.name}`.toLowerCase();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const item of meaningful) {
    const key = `${item.targetFolder}\\${item.file.name}`.toLowerCase();
    if ((seen.get(key) ?? 0) > 1) item.status = "collision";
  }

  /* ---- 5. honest counts for the report ---------------------------- */

  const perPlanned = new Map<string, number>();
  for (const file of movable) {
    const planned = raw.get(file.id) ?? "";
    perPlanned.set(planned, (perPlanned.get(planned) ?? 0) + 1);
  }
  for (const note of reconciled.reuse) note.files = perPlanned.get(note.from) ?? 0;

  for (const mergeNote of reconciled.merges) {
    const sources = mergeNote.sources.map((source) => source.rel.toLowerCase().replace(/\\/g, "/"));
    mergeNote.moving = movable.filter((file) => {
      const rel = relFolder(file.path, root).toLowerCase();
      return sources.some((source) => rel === source || rel.startsWith(`${source}/`));
    }).length;
  }

  meaningful.sort(
    (a, b) => a.targetFolder.localeCompare(b.targetFolder, undefined, { numeric: true }) || byName(a.file, b.file),
  );

  /* ---- 6. earned folders (v2.5) ----------------------------------- */

  // A folder is created because something lands in it or below it — never
  // because a template had a tidy idea. Everything else is reported, not made.
  const targets = meaningful.map((item) => item.targetFolder.toLowerCase().replace(/\//g, "\\"));
  const landsBelow = (folder: string): number => {
    const base = folder.toLowerCase().replace(/\//g, "\\");
    if (!base) return 0;
    return targets.filter((target) => target === base || target.startsWith(`${base}\\`)).length;
  };
  const forced = new Set((options.forceFolders ?? []).map((folder) => folder.toLowerCase().replace(/\//g, "\\")));

  const earnedFolders: EarnedFolder[] = [];
  const skippedFolders: SkippedFolder[] = [];
  const seenFolders = new Set<string>();
  for (const folder of [...reconciled.created, ...reconciled.reuse.map((note) => note.to)]) {
    const clean = folder.replace(/\\/g, "/");
    const key = clean.toLowerCase();
    if (!clean || seenFolders.has(key)) continue;
    seenFolders.add(key);
    if (userProtection(absolute(clean))) {
      skippedFolders.push({ folder: clean, reason: "this folder is protected" });
      continue;
    }
    const count = landsBelow(clean);
    if (count > 0) {
      const direct = meaningful.filter((item) => item.targetFolder.toLowerCase() === key).length;
      earnedFolders.push({
        folder: clean,
        files: count,
        reason: direct > 0 ? `${direct} file${direct === 1 ? "" : "s"} land in it` : `holds ${count} file${count === 1 ? "" : "s"} below it`,
      });
    } else if (forced.has(key)) {
      earnedFolders.push({ folder: clean, files: 0, reason: "you asked to keep this folder" });
    } else {
      skippedFolders.push({ folder: clean, reason: "nothing lands in it or below it" });
    }
  }

  const created = reconciled.created.filter(
    (folder) => earnedFolders.some((earned) => earned.folder.toLowerCase() === folder.toLowerCase()),
  );
  const prunable = reconciled.prunable.filter((folder) => !userProtection(absolute(folder)));

  return {
    items: meaningful,
    protectedFiles,
    keptInFolders,
    reuse: reconciled.reuse,
    merges: reconciled.merges,
    created,
    prunable,
    folders,
    earnedFolders: earnedFolders.sort((a, b) => a.folder.localeCompare(b.folder)),
    skippedFolders: skippedFolders.sort((a, b) => a.folder.localeCompare(b.folder)),
  };
}

/** Kept for callers that only want the moves. */
export function arrangePreview(files: AppFile[], rule: ArrangeRule, basePath = "", options: ArrangePlanOptions = {}): ArrangeItem[] {
  return arrangePlan(files, rule, basePath, options).items;
}

export function summarizeArrange(items: ArrangeItem[]): ArrangeSummaryRow[] {
  const rows = new Map<string, ArrangeSummaryRow>();
  for (const item of items) {
    const row = rows.get(item.targetFolder) ?? {
      folder: item.targetFolder,
      count: 0,
      bytes: 0,
      kinds: [],
      status: "ok" as const,
    };
    row.count += 1;
    row.bytes += item.file.size;
    if (!row.kinds.includes(item.file.kind)) row.kinds.push(item.file.kind);
    if (item.status === "collision") row.status = "collision";
    rows.set(item.targetFolder, row);
  }
  return [...rows.values()].sort((a, b) => a.folder.localeCompare(b.folder, undefined, { numeric: true }));
}

/* ------------------------------------------------------------------ */
/* Duplicates                                                          */
/* ------------------------------------------------------------------ */

export const DEFAULT_DUPLICATE_OPTIONS: DuplicateOptions = {
  byHash: true,
  byAudio: true,
  byImage: true,
  byVisual: true,
  byName: false,
  fuzzy: 80,
};

export function findDuplicates(files: AppFile[], options: DuplicateOptions): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const claimed = new Set<string>();

  // 1. Byte-identical files: same size *and* same hash.
  if (options.byHash) {
    const byHash = new Map<string, AppFile[]>();
    for (const file of files) {
      if (!file.hash) continue;
      const key = `${file.size}:${file.hash}`;
      const list = byHash.get(key) ?? [];
      list.push(file);
      byHash.set(key, list);
    }
    for (const list of byHash.values()) {
      if (list.length < 2) continue;
      const sorted = [...list].sort(byName);
      sorted.forEach((f) => claimed.add(f.id));
      const label = [...sorted].sort((a, b) => a.name.length - b.name.length)[0].name;
      groups.push({
        id: uid("dup"),
        label,
        match: "exact",
        confidence: 100,
        size: sorted[0].size,
        files: sorted,
        reclaimable: sorted[0].size * (sorted.length - 1),
      });
    }
  }

  // 2. Near-duplicates by kind: audio metadata, image resolution, fuzzy names.
  //
  // This used to compare every file with every file *after* it — quadratic, and
  // on a 2 000-file folder that alone took eleven seconds. Files are now only
  // compared when they share something that could plausibly make them the same
  // asset (a word in the name, the same pixel frame, a duration within a few
  // seconds). Everything else is never looked at, and the survivors are grouped
  // with union-find so a chain of copies still ends up as one group.
  const candidates = files.filter((f) => !claimed.has(f.id));
  const modes: { match: "audio" | "image" | "video" | "name"; kinds: FileKind[]; enabled: boolean }[] = [
    { match: "audio", kinds: ["audio"], enabled: options.byAudio },
    { match: "image", kinds: ["image"], enabled: options.byImage },
    // Two exports of the same cut share a duration to within a frame or two —
    // stronger evidence than a similar file name, and it catches renamed renders.
    { match: "video", kinds: ["video"], enabled: options.byAudio || options.byImage },
    { match: "name", kinds: ["image", "video", "audio", "document", "archive", "code", "other"], enabled: options.byName },
  ];

  const MAX_LIST = 24;
  const MAX_PAIRS = 120_000;

  for (const mode of modes) {
    if (!mode.enabled) continue;
    const pool = candidates.filter((f) => mode.kinds.includes(f.kind) && !claimed.has(f.id));
    if (pool.length < 2) continue;

    const floor = mode.match === "image" ? Math.min(options.fuzzy, 60) : options.fuzzy;

    // Blocking index: every key a file could be found under.
    const index = new Map<string, AppFile[]>();
    const remember = (key: string, file: AppFile): void => {
      const list = index.get(key);
      if (!list) index.set(key, [file]);
      else if (list.length < MAX_LIST) list.push(file);
    };

    const durationBucket = (seconds: number, width: number): number => Math.floor(seconds / width);
    for (const file of pool) {
      for (const key of stemKeys(normalizeStem(file.name))) remember(key, file);
      if (file.width && file.height) remember(`x:${file.width}x${file.height}`, file);
      if (mode.match === "audio" && file.duration !== undefined) {
        const bucket = durationBucket(file.duration, 5);
        for (const offset of [-1, 0, 1]) remember(`d:${bucket + offset}`, file);
      }
      if (mode.match === "video" && file.duration !== undefined) {
        const bucket = durationBucket(file.duration, 2);
        for (const offset of [-1, 0, 1]) remember(`d:${bucket + offset}`, file);
      }
    }

    const parent = new Map<string, string>();
    const find = (id: string): string => {
      let root = id;
      while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root) as string;
      // Path compression keeps repeated lookups cheap on long copy chains.
      let walk = id;
      while (walk !== root) {
        const next = parent.get(walk) as string;
        parent.set(walk, root);
        walk = next;
      }
      return root;
    };
    const join = (a: string, b: string): void => {
      const rootA = find(a);
      const rootB = find(b);
      if (rootA === rootB) return;
      parent.set(rootA, rootB);
      if (!parent.has(rootB)) parent.set(rootB, rootB);
      if (!parent.has(rootA)) parent.set(rootA, rootB);
    };

    const seenPairs = new Set<string>();
    const matches: { a: AppFile; b: AppFile; score: number }[] = [];
    let pairs = 0;

    outer: for (const list of index.values()) {
      if (list.length < 2) continue;
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          if (pairs >= MAX_PAIRS) break outer;
          const first = list[i];
          const second = list[j];
          const key = first.id < second.id ? `${first.id}|${second.id}` : `${second.id}|${first.id}`;
          if (seenPairs.has(key)) continue;
          seenPairs.add(key);
          pairs += 1;

          const nameScore = similarity(normalizeStem(first.name), normalizeStem(second.name));

          // Audio: two encodes of the same recording run within a few seconds of
          // each other — duration is stronger evidence than the file name.
          const sameDuration =
            mode.match === "audio" &&
            first.duration !== undefined &&
            second.duration !== undefined &&
            Math.abs(first.duration - second.duration) <= 5;

          // Images: identical pixel dimensions plus a vaguely similar name.
          const sameFrame =
            mode.match === "image" &&
            first.width !== undefined &&
            first.width === second.width &&
            first.height === second.height;

          // Videos: identical length and frame size is a re-export of the same cut.
          const sameCut =
            mode.match === "video" &&
            first.duration !== undefined &&
            second.duration !== undefined &&
            Math.abs(first.duration - second.duration) <= 2 &&
            (!first.width || !second.width || (first.width === second.width && first.height === second.height));

          // A same-name pair whose sizes are within 2% is almost always the same
          // asset re-saved; a pair 25× apart is usually a different asset that
          // merely shares a name, so the size band guards against that.
          const sizeBand =
            first.size > 0 && second.size > 0
              ? Math.max(first.size, second.size) / Math.min(first.size, second.size)
              : Infinity;
          const sameSize = sizeBand <= 1.02;
          const implausible = mode.match === "name" && sizeBand > 25 && first.kind === second.kind;

          let score = Math.max(
            nameScore,
            sameDuration ? 95 : 0,
            sameFrame ? Math.max(nameScore, 70) : 0,
            sameCut ? 96 : 0,
          );
          if (sameSize && nameScore >= 70) score = Math.max(score, 92);
          if (implausible && score < 96) score = 0;
          if (score < floor) continue;

          join(first.id, second.id);
          matches.push({ a: first, b: second, score });
        }
      }
    }

    if (matches.length === 0) continue;

    // Group by component, keeping pool order so the first file seen is the one
    // that names the group.
    const components = new Map<string, AppFile[]>();
    for (const file of pool) {
      if (!parent.has(file.id)) continue;
      const root = find(file.id);
      const list = components.get(root) ?? [];
      list.push(file);
      components.set(root, list);
    }

    const bestByRoot = new Map<string, number>();
    for (const match of matches) {
      const root = find(match.a.id);
      bestByRoot.set(root, Math.max(bestByRoot.get(root) ?? 0, match.score));
    }

    for (const [root, members] of components) {
      if (members.length < 2) continue;
      members.forEach((f) => claimed.add(f.id));
      groups.push({
        id: uid("dup"),
        label: members[0].name,
        match: mode.match,
        confidence: bestByRoot.get(root) ?? floor,
        size: members[0].size,
        files: members,
        reclaimable: members[0].size * (members.length - 1),
      });
    }
  }

  return groups.sort((a, b) => b.reclaimable - a.reclaimable);
}

/** Which copy to keep: highest resolution, then largest, then oldest. */
export function keeperSuggestion(group: DuplicateGroup): AppFile {
  return [...group.files].sort((a, b) => {
    const pixA = (a.width ?? 0) * (a.height ?? 0);
    const pixB = (b.width ?? 0) * (b.height ?? 0);
    if (pixA !== pixB) return pixB - pixA;
    if (a.size !== b.size) return b.size - a.size;
    return new Date(a.modified).getTime() - new Date(b.modified).getTime();
  })[0];
}

/* ------------------------------------------------------------------ */
/* Duplicate review                                                    */
/* ------------------------------------------------------------------ */

export type KeeperStrategy = "best" | "newest" | "oldest" | "largest" | "shortest";

export const KEEPER_STRATEGIES: { id: KeeperStrategy; label: string; hint: string }[] = [
  { id: "best", label: "Best quality", hint: "Highest resolution, then largest, then oldest" },
  { id: "newest", label: "Newest", hint: "Keep the most recently modified copy" },
  { id: "oldest", label: "Oldest", hint: "Keep the original" },
  { id: "largest", label: "Largest", hint: "Keep the copy with the most bytes" },
  { id: "shortest", label: "Shortest path", hint: "Keep the copy closest to the top of the tree" },
];

/** Picks the copy to keep according to a review strategy. */
export function pickKeeper(group: DuplicateGroup, strategy: KeeperStrategy = "best"): AppFile {
  const files = group.files;
  if (strategy === "best") return keeperSuggestion(group);
  const sorted = [...files].sort((a, b) => {
    if (strategy === "newest") return new Date(b.modified).getTime() - new Date(a.modified).getTime();
    if (strategy === "oldest") return new Date(a.modified).getTime() - new Date(b.modified).getTime();
    if (strategy === "largest") return b.size - a.size;
    return a.path.split(/[\\/]+/).length - b.path.split(/[\\/]+/).length || a.path.length - b.path.length;
  });
  return sorted[0] ?? files[0];
}

export interface DuplicateFilter {
  minBytes: number;
  crossFolderOnly: boolean;
  /** Only show groups whose members are all media. */
  mediaOnly: boolean;
}

export const DEFAULT_DUPLICATE_FILTER: DuplicateFilter = {
  minBytes: 0,
  crossFolderOnly: false,
  mediaOnly: false,
};

export function filterDuplicateGroups(groups: DuplicateGroup[], filter: DuplicateFilter): DuplicateGroup[] {
  return groups.filter((group) => {
    if (group.reclaimable < filter.minBytes) return false;
    if (filter.crossFolderOnly) {
      const folders = new Set(group.files.map((file) => file.folder.toLowerCase()));
      if (folders.size < 2) return false;
    }
    if (filter.mediaOnly) {
      const media = group.files.every((file) => file.kind === "image" || file.kind === "video" || file.kind === "audio");
      if (!media) return false;
    }
    return true;
  });
}

export interface DuplicateStats {
  groups: number;
  files: number;
  extras: number;
  reclaimable: number;
  biggest: number;
  byMatch: { match: DuplicateGroup["match"]; groups: number; bytes: number }[];
}

export function duplicateStats(groups: DuplicateGroup[]): DuplicateStats {
  const byMatch = new Map<DuplicateGroup["match"], { groups: number; bytes: number }>();
  let files = 0;
  let reclaimable = 0;
  let biggest = 0;
  for (const group of groups) {
    files += group.files.length;
    reclaimable += group.reclaimable;
    biggest = Math.max(biggest, group.size);
    const entry = byMatch.get(group.match) ?? { groups: 0, bytes: 0 };
    entry.groups += 1;
    entry.bytes += group.reclaimable;
    byMatch.set(group.match, entry);
  }
  return {
    groups: groups.length,
    files,
    extras: groups.reduce((sum, group) => sum + Math.max(0, group.files.length - 1), 0),
    reclaimable,
    biggest,
    byMatch: [...byMatch.entries()].map(([match, value]) => ({ match, ...value })),
  };
}

/** How similar two images are, 0–100, from their 64-bit dHash. */
export function similarityPercent(a: string, b: string): number {
  const distance = hamming(a, b);
  return Math.round(Math.max(0, 100 - (distance / 32) * 100));
}

/** Badge tone for a duplicate match kind. */
export function matcherTone(match: DuplicateGroup["match"]): "neutral" | "ok" | "warn" | "danger" | "accent" {
  if (match === "exact") return "ok";
  if (match === "name") return "neutral";
  return "accent";
}

export const MATCH_LABEL: Record<DuplicateGroup["match"], string> = {
  exact: "Byte-identical",
  audio: "Same audio",
  image: "Same picture",
  video: "Same cut",
  visual: "Visually similar",
  name: "Similar name",
};

/* ------------------------------------------------------------------ */
/* Batch rename                                                        */
/* ------------------------------------------------------------------ */

export const DEFAULT_RENAME_OPTIONS: RenameOptions = {
  pattern: "{name}-{counter}",
  find: "",
  replace: "",
  caseMode: "keep",
  startIndex: 1,
  seqPadding: 3,
};

export const RENAME_TOKENS = [
  { token: "{name}", label: "Original name" },
  { token: "{ext}", label: "Extension" },
  { token: "{counter}", label: "Sequence" },
  { token: "{date}", label: "Modified date" },
  { token: "{yyyy}", label: "Year" },
  { token: "{mm}", label: "Month" },
  { token: "{kind}", label: "File kind" },
  { token: "{size}", label: "Size" },
  { token: "{folder}", label: "Parent folder" },
];

function applyCase(value: string, mode: RenameOptions["caseMode"]): string {
  if (mode === "lower") return value.toLowerCase();
  if (mode === "upper") return value.toUpperCase();
  if (mode === "title") {
    return value
      .toLowerCase()
      .replace(/(^|[\s_-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  }
  return value;
}

export function buildPatternName(file: AppFile, options: RenameOptions, index: number): string {
  const d = new Date(file.modified);
  const safe = (fn: () => string) => (Number.isNaN(d.getTime()) ? "" : fn());
  // Keep the original casing: renaming IMG_0421.HEIC must not become .heic.
  const dotIndex = file.name.lastIndexOf(".");
  const ext = dotIndex > 0 ? file.name.slice(dotIndex + 1) : "";
  const tokens: Record<string, string> = {
    "{name}": stemOf(file.name),
    "{ext}": ext,
    "{counter}": `${index}`.padStart(options.seqPadding, "0"),
    "{date}": safe(() => d.toISOString().slice(0, 10)),
    "{yyyy}": safe(() => `${d.getFullYear()}`),
    "{mm}": safe(() => `${d.getMonth() + 1}`.padStart(2, "0")),
    "{kind}": KIND_CONFIG[file.kind].label,
    "{size}": humanBytes(file.size).replace(" ", ""),
    "{folder}": file.folder,
  };

  let out = options.pattern || "{name}";
  for (const [token, value] of Object.entries(tokens)) out = out.split(token).join(value);

  // Keep the original extension unless the pattern already carries one.
  const patternHasExt = options.pattern.includes("{ext}") || /\.[a-z0-9]{1,6}$/i.test(options.pattern);
  const stem = patternHasExt ? out : `${out}.${ext}`;

  let next = stem;
  if (options.find) {
    next = next.split(options.find).join(options.replace);
  }
  // Case changes apply to the stem so extensions stay lowercase-safe.
  const dot = next.lastIndexOf(".");
  const nextStem = dot > 0 ? next.slice(0, dot) : next;
  const nextExt = dot > 0 ? next.slice(dot) : "";
  return sanitizeName(applyCase(nextStem, options.caseMode) + nextExt);
}

export function applyRename(files: AppFile[], options: RenameOptions): RenameRow[] {
  const ordered = [...files].sort(byName);
  const rows: RenameRow[] = ordered.map((file, i) => {
    const nextName = buildPatternName(file, options, options.startIndex + i);
    return { file, nextName, changed: nextName !== file.name, conflict: false };
  });

  const used = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.file.folder}\\${row.nextName}`.toLowerCase();
    used.set(key, (used.get(key) ?? 0) + 1);
  }
  for (const row of rows) {
    const key = `${row.file.folder}\\${row.nextName}`.toLowerCase();
    if ((used.get(key) ?? 0) > 1) row.conflict = true;
    if (!row.nextName.trim()) row.error = "Empty name";
  }
  return rows;
}

/** Pattern → folder name. Same tokens as files, minus anything extension-shaped. */
export function buildFolderName(name: string, options: RenameOptions, index: number): string {
  const tokens: Record<string, string> = {
    "{name}": name,
    "{counter}": `${index}`.padStart(options.seqPadding, "0"),
    "{folder}": name,
    "{ext}": "",
    "{date}": "",
    "{yyyy}": "",
    "{mm}": "",
    "{kind}": "Folder",
    "{size}": "",
  };
  let out = options.pattern || "{name}";
  for (const [token, value] of Object.entries(tokens)) out = out.split(token).join(value);
  if (options.find) out = out.split(options.find).join(options.replace);
  out = applyCase(out, options.caseMode);
  // A folder name must not end in a dot or a space on Windows.
  return sanitizeName(out).replace(/[.\s]+$/, "");
}

/** Plans folder renames with the same pattern engine files use. */
export function applyFolderRename(
  folders: { id?: string; name: string; path: string }[],
  options: RenameOptions,
): FolderRenameRow[] {
  const ordered = [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  const rows: FolderRenameRow[] = ordered.map((folder, index) => {
    // Folders have no extension, so the pattern engine runs without one.
    const nextName = buildFolderName(folder.name, options, options.startIndex + index);
    return { id: folder.id ?? folder.path, name: folder.name, path: folder.path, nextName, changed: nextName !== folder.name, conflict: false };
  });

  const used = new Map<string, number>();
  for (const row of rows) {
    const parent = row.path.replace(/[\\/][^\\/]+$/, "");
    const key = `${parent}\\${row.nextName}`.toLowerCase();
    used.set(key, (used.get(key) ?? 0) + 1);
  }
  for (const row of rows) {
    const parent = row.path.replace(/[\\/][^\\/]+$/, "");
    const key = `${parent}\\${row.nextName}`.toLowerCase();
    if ((used.get(key) ?? 0) > 1) row.conflict = true;
    if (!row.nextName.trim()) row.error = "Empty name";
    if (/[\\/:*?"<>|]/.test(row.nextName)) row.error = "Illegal character";
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Folder styles (desktop.ini)                                         */
/* ------------------------------------------------------------------ */

export const FOLDER_COLORS = [
  "#f59e0b",
  "#38bdf8",
  "#a78bfa",
  "#34d399",
  "#f472b6",
  "#fb7185",
  "#94a3b8",
  "#eab308",
];

export function iconFileName(style: FolderStyle): string {
  return `${style.glyph}-${style.color.replace("#", "")}.ico`;
}

export function buildDesktopIni(style: FolderStyle, iconDir = "%APPDATA%\\ArrangeIt\\icons"): string {
  const icon = style.iconPath ?? `${iconDir}\\${iconFileName(style)}`;
  return [
    "[.ShellClassInfo]",
    "ConfirmFileOp=0",
    "NoSharing=1",
    `IconFile=${icon}`,
    "IconIndex=0",
    `InfoTip=${style.tooltip || `ArrangeIt · ${style.folder}`}`,
    `IconResource="${icon}",0`,
    "",
    "[ViewState]",
    "Mode=",
    "Vid=",
    "FolderType=Documents",
    "",
  ].join("\r\n");
}

/**
 * The exact sequence Windows needs for a folder to pick up `desktop.ini`.
 * `attrib +r` blocks the shell from regenerating the folder metadata, `+s +h`
 * hides the ini, and `ie4uinit -show` flushes the icon cache without a reboot.
 */
export function styleSteps(style: FolderStyle, root = "C:\\"): StyleStep[] {
  const folder = `${root}${style.folder}`.replace(/\\+/g, "\\");
  return [
    { command: `icon → ${iconFileName(style)}`, ok: true, detail: "16/32/48/256 px icon generated" },
    { command: `write "${folder}\\desktop.ini"`, ok: true, detail: "IconResource + InfoTip written" },
    { command: `attrib +r "${folder}"`, ok: true, detail: "Folder marked so Windows honours desktop.ini" },
    {
      command: `attrib +s +h "${folder}\\desktop.ini"`,
      ok: true,
      detail: style.hideSystemFiles ? "Hidden + system" : "Left visible",
    },
    { command: "ie4uinit.exe -show", ok: true, detail: "Shell icon cache refreshed" },
  ];
}

/* ------------------------------------------------------------------ */
/* Demo audio waveform + image gradients (preview placeholders)        */
/* ------------------------------------------------------------------ */

/** Deterministic 42-bar waveform derived from the file name hash. */
export function waveform(seed: string, bars = 42): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < bars; i += 1) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const base = Math.abs(h % 1000) / 1000;
    // Envelope so the wave looks like real music, not noise.
    const t = i / (bars - 1);
    const env = 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, Math.max(0, t * 1.15)));
    out.push(Math.max(0.08, Math.min(1, base * env + 0.18)));
  }
  return out;
}

export function gradientFor(seed: string, color: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return `linear-gradient(135deg, ${color} 0%, hsl(${h} 70% 45%) 55%, hsl(${(h + 55) % 360} 65% 30%) 100%)`;
}

/* ------------------------------------------------------------------ */
/* Perceptual hashing (dHash)                                          */
/* ------------------------------------------------------------------ */

/** Number of differing bits between two 16-hex dHash signatures. */
export function hamming(a: string, b: string): number {
  let diff = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) {
    const xor = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    diff += ((xor & 1) + ((xor >> 1) & 1) + ((xor >> 2) & 1) + ((xor >> 3) & 1));
  }
  return diff;
}

export interface SignatureEntry {
  path: string;
  hash: string;
}

/**
 * Groups images whose dHash differs by at most `threshold` bits (0–64).
 * This catches re-saves, resizes, crops-adjacent shots and renamed copies that
 * byte-level hashing can never match.
 */
export function clusterSignatures(entries: SignatureEntry[], threshold = 8): SignatureEntry[][] {
  const clusters: SignatureEntry[][] = [];
  for (const entry of entries) {
    const hit = clusters.find((cluster) => hamming(cluster[0].hash, entry.hash) <= threshold);
    if (hit) hit.push(entry);
    else clusters.push([entry]);
  }
  return clusters.filter((cluster) => cluster.length > 1);
}

/**
 * Turns perceptual signatures into duplicate groups. Files already grouped by a
 * stronger signal (exact hash) are skipped by the caller via `exclude`.
 */
export function visualDuplicateGroups(
  entries: SignatureEntry[],
  files: AppFile[],
  threshold = 10,
  exclude: Set<string> = new Set(),
): DuplicateGroup[] {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const usable = entries.filter((entry) => !exclude.has(entry.path) && byPath.has(entry.path));
  const clusters = clusterSignatures(usable, threshold);

  return clusters.map((cluster) => {
    const groupFiles = cluster
      .map((entry) => byPath.get(entry.path))
      .filter((file): file is AppFile => Boolean(file))
      .sort(byName);
    const average =
      cluster.reduce((sum, entry) => sum + hamming(cluster[0].hash, entry.hash), 0) / Math.max(1, cluster.length);
    return {
      id: uid("dup"),
      label: groupFiles[0]?.name ?? "Similar images",
      match: "visual" as const,
      confidence: Math.round(Math.max(55, 100 - average * 4)),
      size: groupFiles[0]?.size ?? 0,
      files: groupFiles,
      reclaimable: groupFiles.slice(1).reduce((sum, file) => sum + file.size, 0),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Folder intelligence                                                 */
/* ------------------------------------------------------------------ */

export function dominantKind(files: AppFile[]): FileKind {
  const counts = new Map<FileKind, number>();
  for (const file of files) {
    if (file.kind === "other") continue;
    counts.set(file.kind, (counts.get(file.kind) ?? 0) + 1);
  }
  let best: FileKind = "other";
  let bestCount = 0;
  for (const [kind, count] of counts) {
    if (count > bestCount) {
      best = kind;
      bestCount = count;
    }
  }
  return best;
}

export function presetForKind(kind: FileKind): StylePreset {
  const byId = (id: string) => STYLE_PRESETS.find((preset) => preset.id === id) ?? STYLE_PRESETS[0];
  switch (kind) {
    case "image":
      return byId("images");
    case "audio":
      return byId("audio");
    case "video":
      return byId("video");
    case "document":
      return byId("docs");
    case "code":
      return byId("code");
    case "archive":
      return byId("archive");
    default:
      return byId("archive");
  }
}

const DAY = 86_400_000;

/**
 * Turns the folder contents into a short, ranked to-do list. Everything here is
 * derived from data the app already has — no telemetry, no AI service.
 */
export interface InsightContext {
  /** v2.5 — empty folders, already classified. */
  empties?: { junk: { rel: string; name: string }[] };
  /** v2.5 — related-file clusters. */
  projects?: { label: string; files: AppFile[]; folders: string[]; destination: string; scattered: boolean; reason: string }[];
  /** v2.5 — the user's protected folders. */
  protections?: ProtectionEntry[];
  /** v2.5 — learned templates that passed the threshold. */
  templates?: { name: string; confidence: number; levels: string[] }[];
  /** v2.5 — threshold below which a learned template is not offered. */
  templateThreshold?: number;
}

export function buildInsights(
  files: AppFile[],
  folders: { name: string; files: number; bytes: number }[],
  groups: DuplicateGroup[],
  styledFolders: Set<string>,
  context: InsightContext = {},
): Insight[] {
  const insights: Insight[] = [];
  const now = Date.now();

  const reclaimable = groups.reduce((sum, group) => sum + group.reclaimable, 0);
  if (reclaimable > 0) {
    insights.push({
      id: "duplicates",
      kind: "duplicates",
      title: `${groups.length} duplicate group${groups.length === 1 ? "" : "s"}`,
      detail: "Byte-identical or visually similar copies are safe to recycle — keep one of each.",
      impact: `${humanBytes(reclaimable)} reclaimable`,
      actionLabel: "Review duplicates",
      target: "duplicates",
      files: groups.flatMap((group) => group.files.map((file) => file.id)),
      count: groups.reduce((sum, group) => sum + group.files.length - 1, 0),
    });
  }

  const screenshots = files.filter((file) => /screenshot|screen[ -]?shot|snip|grab|frame \d{4}/i.test(file.name));
  if (screenshots.length >= 5) {
    insights.push({
      id: "screenshots",
      kind: "screenshots",
      title: `${screenshots.length} screenshots are loose`,
      detail: "They bury real photos in the same folder. Grouping by month usually fixes the scroll.",
      impact: humanBytes(screenshots.reduce((sum, file) => sum + file.size, 0)),
      actionLabel: "Group photos by month",
      target: "arrange",
      rule: { mode: "date", dateGranularity: "month" },
      files: screenshots.map((file) => file.id),
      count: screenshots.length,
    });
  }

  const big = files.filter((file) => file.size >= 100 * 1024 * 1024);
  if (big.length > 0) {
    insights.push({
      id: "large",
      kind: "large",
      title: `${big.length} file${big.length === 1 ? "" : "s"} over 100 MB`,
      detail: "These dominate your disk usage. Bucket them by size, then move the huge ones to a spare drive.",
      impact: humanBytes(big.reduce((sum, file) => sum + file.size, 0)),
      actionLabel: "Plan by size",
      target: "arrange",
      rule: { mode: "size", sizeRanges: DEFAULT_SIZE_RANGES.slice(3) },
      files: big.map((file) => file.id),
      count: big.length,
    });
  }

  const stale = files.filter((file) => now - new Date(file.modified).getTime() > 3 * 365 * DAY);
  if (stale.length >= 5) {
    insights.push({
      id: "stale",
      kind: "stale",
      title: `${stale.length} files untouched for 3+ years`,
      detail: "A year-based archive keeps the active folder light without deleting anything.",
      impact: humanBytes(stale.reduce((sum, file) => sum + file.size, 0)),
      actionLabel: "Group by year",
      target: "arrange",
      rule: { mode: "date", dateGranularity: "year" },
      files: stale.map((file) => file.id),
      count: stale.length,
    });
  }

  const installers = files.filter(
    (file) => /\.(exe|msi|zip|rar|7z|iso)$/i.test(file.name) && now - new Date(file.modified).getTime() > 90 * DAY,
  );
  if (installers.length >= 3) {
    insights.push({
      id: "installers",
      kind: "installers",
      title: `${installers.length} old installers and archives`,
      detail: "Probably already installed or extracted. One folder by extension keeps them findable.",
      impact: humanBytes(installers.reduce((sum, file) => sum + file.size, 0)),
      actionLabel: "Group by extension",
      target: "arrange",
      rule: { mode: "ext" },
      files: installers.map((file) => file.id),
      count: installers.length,
    });
  }

  // A folder that mixes many kinds is a junk drawer.
  const junkDrawers = folders
    .map((folder) => {
      const inner = files.filter((file) => file.folder === folder.name);
      return { folder, kinds: new Set(inner.map((file) => file.kind)), inner };
    })
    .filter((entry) => entry.inner.length >= 15 && entry.kinds.size >= 5)
    .sort((a, b) => b.kinds.size - a.kinds.size)
    .slice(0, 2);

  for (const entry of junkDrawers) {
    insights.push({
      id: `mixed-${entry.folder.name}`,
      kind: "mixed",
      title: `${entry.folder.name} mixes ${entry.kinds.size} file types`,
      detail: "A classic junk drawer. Sorting by type takes one run and is fully reversible.",
      impact: `${entry.inner.length} files`,
      actionLabel: "Tidy by type",
      target: "arrange",
      rule: { mode: "type" },
      folder: undefined,
      files: entry.inner.map((file) => file.id),
      count: entry.inner.length,
    });
  }

  const clusters = [...similarityBuckets(files, 85).entries()].filter(([, group]) => group.length >= 3);
  if (clusters.length > 0) {
    const biggest = clusters.sort((a, b) => b[1].length - a[1].length)[0];
    insights.push({
      id: "similar",
      kind: "similar",
      title: `${clusters.length} look-alike name cluster${clusters.length === 1 ? "" : "s"}`,
      detail: `“${biggest[0]}” alone has ${biggest[1].length} variants — probably duplicates or versions.`,
      impact: `${clusters.reduce((sum, [, group]) => sum + group.length, 0)} files`,
      actionLabel: "Cluster similar names",
      target: "arrange",
      rule: { mode: "similarity", similarityThreshold: 85 },
      files: clusters.flatMap(([, group]) => group.map((file) => file.id)),
      count: clusters.length,
    });
  }

  // The single heaviest file, clickable straight from the insight card.
  const heaviest = [...files].sort((a, b) => b.size - a.size)[0];
  if (heaviest && heaviest.size >= 50 * 1024 * 1024) {
    const share = files.reduce((sum, file) => sum + file.size, 0);
    insights.push({
      id: "heaviest",
      kind: "large",
      title: `Largest file: ${heaviest.name}`,
      detail: `${humanBytes(heaviest.size)} — ${Math.round((heaviest.size / Math.max(1, share)) * 100)}% of this folder. It lives in ${heaviest.folder}.`,
      impact: humanBytes(heaviest.size),
      actionLabel: "Show it",
      target: "files",
      files: [heaviest.id],
      count: 1,
    });
  }

  // Style nudge: the biggest unstyled folder gets a suggested preset.
  const unstyled = folders
    .filter((folder) => !styledFolders.has(folder.name) && folder.files >= 3)
    .sort((a, b) => b.files - a.files)[0];
  if (unstyled) {
    const inner = files.filter((file) => file.folder === unstyled.name);
    const preset = presetForKind(dominantKind(inner));
    insights.push({
      id: `unstyled-${unstyled.name}`,
      kind: "unstyled",
      title: `${unstyled.name} has no icon yet`,
      detail: `Mostly ${KIND_CONFIG[dominantKind(inner)].plural.toLowerCase()} — the “${preset.label}” badge fits.`,
      impact: `${unstyled.files} files`,
      actionLabel: "Style it",
      target: "styles",
      folder: unstyled.name,
      preset,
      files: inner.map((file) => file.id),
      count: unstyled.files,
    });
  }

  /* ---- v2.5: the new insight kinds -------------------------------- */

  /** Every new insight carries the same four things: id, reason, buttons, a way out. */
  const push = (insight: Insight) => {
    insights.push({
      severity: "suggestion",
      dismissible: true,
      summary: insight.detail,
      actions: [{ label: insight.actionLabel, tool: insight.target, primary: true }],
      ...insight,
    });
  };

  // 1. Empty folders — a review, never a removal.
  const empties = context.empties?.junk ?? [];
  if (empties.length > 0) {
    push({
      id: "empty-folders",
      kind: "empty-folders",
      title: `${empties.length} empty folder${empties.length === 1 ? "" : "s"}`,
      detail:
        "Nothing inside them and nothing below them. They are structure only if you say so — reviewing is free, and removal goes to the Recycle Bin.",
      impact: `${empties.length} folder${empties.length === 1 ? "" : "s"}`,
      actionLabel: `Review ${empties.length} folder${empties.length === 1 ? "" : "s"}`,
      target: "empty",
      affectedFolders: empties.map((folder) => folder.rel),
      actions: [
        { label: `Review ${empties.length} folder${empties.length === 1 ? "" : "s"}`, tool: "empty", primary: true },
        { label: "Keep them all", tool: "empty", params: { keep: empties.map((folder) => folder.rel) } },
      ],
      count: empties.length,
      weight: 55,
    });
  }

  // 2. Related files scattered across folders.
  const scattered = (context.projects ?? []).filter((cluster) => cluster.scattered && cluster.files.length >= 3);
  if (scattered.length > 0) {
    const spread = new Set(scattered.flatMap((cluster) => cluster.folders)).size;
    const loose = scattered.reduce((sum, cluster) => sum + cluster.files.length, 0);
    push({
      id: "scattered-projects",
      kind: "scattered",
      title: `${scattered.length} project${scattered.length === 1 ? "" : "s"} spread over ${spread} folders`,
      detail: `“${scattered[0].label}” alone has ${scattered[0].files.length} files in ${scattered[0].folders.length} folders. Grouping reads them from one place without touching their names.`,
      impact: `${loose} files`,
      actionLabel: "Review related files",
      target: "arrange",
      affectedFolders: [...new Set(scattered.flatMap((cluster) => cluster.folders))],
      files: scattered.flatMap((cluster) => cluster.files.map((file) => file.id)),
      actions: [
        { label: "Review related files", tool: "arrange", params: { section: "projects" }, primary: true },
        { label: "Show the files", tool: "files", params: { ids: scattered.flatMap((cluster) => cluster.files.map((file) => file.id)) } },
      ],
      count: loose,
      weight: 60,
    });
  }

  // 3. Naming inconsistencies.
  const naming = detectNamingIssues(files).slice(0, 1)[0];
  if (naming) {
    push({
      id: naming.id,
      kind: "naming",
      title: naming.title,
      detail: naming.detail,
      impact: `${naming.files.length} files`,
      actionLabel: "Show them",
      target: "files",
      files: naming.files,
      actions: [
        { label: "Show them", tool: "files", params: { ids: naming.files }, primary: true },
        { label: "Review renames", tool: "rename", params: { ids: naming.files } },
      ],
      count: naming.files.length,
      weight: 30,
    });
  }

  // 4. Protected folders worth a second look (old, or roomy).
  const entries = (context.protections ?? []).filter((entry) => entry.source === "user");
  const aging = entries.filter((entry) => {
    const made = Date.parse(entry.createdAt);
    return Number.isFinite(made) && now - made > 180 * DAY;
  });
  if (aging.length > 0) {
    push({
      id: "protection-review",
      kind: "protection-review",
      title: `${aging.length} protected folder${aging.length === 1 ? "" : "s"} to re-check`,
      detail: "You protected these a while ago. Arrange never touches them — check the list is still what you meant.",
      impact: `${aging.length} folder${aging.length === 1 ? "" : "s"}`,
      actionLabel: "Review protections",
      target: "protect",
      affectedFolders: aging.map((entry) => entry.path),
      actions: [
        { label: "Review protections", tool: "protect", primary: true },
        { label: "Show protected files", tool: "files", params: { protected: true } },
      ],
      count: aging.length,
      weight: 20,
    });
  }

  // 5. A learned template that is ready to be offered.
  const threshold = context.templateThreshold ?? 0.7;
  const ready = (context.templates ?? []).filter((template) => template.confidence >= threshold);
  if (ready.length > 0) {
    const best = [...ready].sort((a, b) => b.confidence - a.confidence)[0];
    push({
      id: "template-opportunity",
      kind: "template-opportunity",
      title: `A structure you keep using: ${best.name}`,
      detail: `Built from your own previous moves — ${Math.round(best.confidence * 100)} % of them follow ${best.levels.join(" → ")}.`,
      impact: `${Math.round(best.confidence * 100)} % match`,
      actionLabel: "Use learned template",
      target: "learn",
      actions: [
        { label: "Use learned template", tool: "learn", params: { name: best.name }, primary: true },
        { label: "Review templates", tool: "protect", params: { section: "templates" } },
      ],
      count: ready.length,
      weight: 45,
    });
  }

  return insights.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
}
