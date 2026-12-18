/**
 * Project clusters — files that belong to one piece of work.
 *
 * `companions.ts` already keeps a `.psd` with its preview, a `.zip` with its
 * parts, a project file with its media. That is a *mechanical* relationship.
 * This module is about the human one:
 *
 *   acme_brief.pdf   acme_logo.ai   acme_logo.png   acme_final.mp4   random.jpg
 *   └──────────────────────── one project ────────────────────────┘   └ alone ┘
 *
 * Five different extensions, no companion links, and an obvious cluster to the
 * person who made them.
 *
 * The scoring is deliberately conservative — two *independent* signals are
 * required before files are called a project, because "Smith" is also two
 * different clients:
 *
 *   signal       weight  what it means
 *   -----------  ------  ------------------------------------------------------
 *   name        3       the same project word in the stem (`acme`)
 *   stem        2       stems that are ≥60 % similar after stripping versions
 *   folder      1       they already sit together
 *   time        1       modified within the window (default 14 days)
 *   extension   2       design files with design files, video with video
 *
 * Six points is the floor: two kinds of evidence plus one more, or three
 * independent ones. A single shared word is three points and never enough.
 *
 * Pure: no I/O, no clock except the dates already on the files.
 */

import type { AppFile } from "./types";
import { findCompanions } from "./companions";

export interface ProjectSignal {
  kind: "name" | "stem" | "folder" | "time" | "extension";
  detail: string;
  weight: number;
}

export interface ProjectCluster {
  id: string;
  /** `Acme` — the word the cluster is known by. */
  label: string;
  key: string;
  files: AppFile[];
  extensions: string[];
  /** 0–100, sum of the signal weights. */
  score: number;
  /** 0–1, for display next to the reason. */
  confidence: number;
  signals: ProjectSignal[];
  /** Folders the files live in today (relative to the root). */
  folders: string[];
  /** True when the files are spread over more than one folder. */
  scattered: boolean;
  /** `Design`, `Video`, `Audio`, `Documents`, `Images`, `Code`, `3D`. */
  discipline: string;
  /** Where the cluster would live: `Projects/Acme`. */
  destination: string;
  reason: string;
}

export interface ProjectOptions {
  /** Files modified within this many days support each other. */
  windowDays?: number;
  /** Leave files that belong to a companion bundle out of the clusters. */
  companions?: "exclude" | "allow";
  /** Minimum score before a group is a cluster. */
  minScore?: number;
  /** Minimum files; two is the floor. */
  minFiles?: number;
}

const DEFAULT_WINDOW = 14;
const DEFAULT_MIN_SCORE = 6;

/* ------------------------------------------------------------------ */
/* Signals                                                             */
/* ------------------------------------------------------------------ */

const EXT_DISCIPLINE: Record<string, string> = {
  psd: "Design", ai: "Design", indd: "Design", sketch: "Design", fig: "Design", xd: "Design", afdesign: "Design", afphoto: "Design",
  png: "Images", jpg: "Images", jpeg: "Images", tif: "Images", tiff: "Images", webp: "Images", heic: "Images", bmp: "Images",
  mp4: "Video", mov: "Video", mkv: "Video", avi: "Video", webm: "Video", prproj: "Video", aep: "Video", drp: "Video", m4v: "Video",
  wav: "Audio", mp3: "Audio", flac: "Audio", aac: "Audio", m4a: "Audio", aiff: "Audio", als: "Audio", flp: "Audio", logicx: "Audio",
  pdf: "Documents", doc: "Documents", docx: "Documents", xls: "Documents", xlsx: "Documents", ppt: "Documents", pptx: "Documents", rtf: "Documents",
  blend: "3D", fbx: "3D", obj: "3D", gltf: "3D", glb: "3D", stl: "3D", c4d: "3D", ma: "3D",
  ts: "Code", tsx: "Code", js: "Code", jsx: "Code", py: "Code", rs: "Code", go: "Code", java: "Code", css: "Code", html: "Code",
};

/** Which disciplines sit comfortably in the same project. */
const NEIGHBOURS: Record<string, string[]> = {
  Design: ["Design", "Images", "Documents"],
  Images: ["Images", "Design", "Documents"],
  Video: ["Video", "Audio", "Images", "Documents"],
  Audio: ["Audio", "Video", "Documents"],
  Documents: ["Documents", "Design", "Images", "Video", "Audio", "Code", "3D"],
  Code: ["Code", "Documents", "Images"],
  "3D": ["3D", "Images", "Design", "Video"],
};

/** Words that name a *kind* of file rather than a project. */
const GENERIC = new Set([
  "img", "image", "photo", "pic", "dsc", "dcim", "screenshot", "screen", "shot", "video", "clip", "audio", "track", "song",
  "file", "document", "doc", "scan", "copy", "final", "new", "untitled", "temp", "tmp", "misc", "other", "sample", "test",
  "output", "render", "export", "draft", "master", "version", "backup", "download", "downloads", "just", "for",
]);

const disciplineOf = (ext: string): string | null => EXT_DISCIPLINE[ext] ?? null;

const extOf = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

const stemOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

/** `acme_logo (2).ai` → `acme logo`. Local copy so this module stays standalone. */
function normalizeStem(name: string): string {
  return stemOf(name)
    .toLowerCase()
    .replace(/\((?:copy|copie|\d+)\)/g, " ")
    .replace(/\[(?:copy|copie|\d+)\]/g, " ")
    .replace(/\b(copy|copie|final|export|edit|master)\b\s*\d*$/g, " ")
    .replace(/\bcopy\b/g, " ")
    .replace(/[\s._-]v\d+$/g, " ")
    .replace(/(?:[\s._-]\d{1,2}){1,2}$/g, " ")
    .replace(/^\s*\d{1,3}[\s._-]+/, " ")
    .replace(/[\s._-]+/g, " ")
    .trim();
}

/** Memoised bigrams: the same stems are compared again and again. */
const BIGRAMS = new Map<string, Set<string>>();

const bigramSet = (value: string): Set<string> => {
  const cached = BIGRAMS.get(value);
  if (cached) return cached;
  const set = new Set<string>();
  for (let i = 0; i < value.length - 1; i += 1) set.add(value.slice(i, i + 2));
  if (BIGRAMS.size > 40_000) BIGRAMS.clear();
  BIGRAMS.set(value, set);
  return set;
};

/** Dice coefficient over character bigrams — the same idea as `engine.similarity`. */
function similarity(a: string, b: string): number {
  const bigrams = bigramSet;
  const A = bigrams(a);
  const B = bigrams(b);
  if (A.size === 0 || B.size === 0) return a === b ? 100 : 0;
  let overlap = 0;
  for (const gram of A) if (B.has(gram)) overlap += 1;
  return Math.round((200 * overlap) / (A.size + B.size));
}

/** The word a cluster is known by: the first meaningful stem word. */
export function projectKey(file: AppFile): string {
  const words = normalizeStem(file.name).split(/\s+/).filter(Boolean);
  for (const word of words) {
    if (word.length < 3) continue;
    if (GENERIC.has(word)) continue;
    if (/^\d+$/.test(word)) continue;
    return word;
  }
  return "";
}

function dayValue(file: AppFile): number | null {
  const time = Date.parse(file.modified ?? "");
  return Number.isFinite(time) ? Math.floor(time / 86_400_000) : null;
}

/* ------------------------------------------------------------------ */
/* Detection                                                           */
/* ------------------------------------------------------------------ */

export function detectProjects(files: AppFile[], root = "", options: ProjectOptions = {}): ProjectCluster[] {
  const windowDays = options.windowDays ?? DEFAULT_WINDOW;
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;
  const minFiles = options.minFiles ?? 2;
  const base = root.replace(/[\\/]+$/, "").toLowerCase();

  const relativeFolder = (file: AppFile): string => {
    const path = file.path.replace(/\//g, "\\");
    const lower = path.toLowerCase();
    if (base && lower.startsWith(`${base}\\`)) {
      const rest = path.slice(base.length + 1);
      const parts = rest.split("\\");
      parts.pop();
      return parts.join("/");
    }
    return file.folder ?? "";
  };

  // A file that already belongs to a companion bundle (.exe + .dll, .zip + .z01,
  // .mp4 + .srt) is pinned by that relationship. Clustering must not overrule it.
  const pinned = findCompanions(files).byFile;

  const buckets = new Map<string, AppFile[]>();
  for (const file of files) {
    if (options.companions === "exclude" && pinned.has(file.id)) continue;
    const key = projectKey(file);
    if (!key) continue;
    const list = buckets.get(key) ?? [];
    list.push(file);
    buckets.set(key, list);
  }

  const clusters: ProjectCluster[] = [];

  for (const [key, bucket] of buckets) {
    if (bucket.length < minFiles) continue;

    const extensions = [...new Set(bucket.map((file) => extOf(file.name)).filter(Boolean))];
    if (extensions.length < 2) continue; // Feature 2: two extensions or nothing

    // Dominant discipline, weighted by file count.
    const tally = new Map<string, number>();
    for (const file of bucket) {
      const discipline = disciplineOf(extOf(file.name));
      if (!discipline) continue;
      tally.set(discipline, (tally.get(discipline) ?? 0) + 1);
    }
    const discipline = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Documents";

    const signals: ProjectSignal[] = [];
    const stems = bucket.map((file) => normalizeStem(file.name));
    const allShareWord = bucket.every((file) => normalizeStem(file.name).split(/\s+/).includes(key));
    if (allShareWord) {
      signals.push({ kind: "name", weight: 3, detail: `every file carries the word “${key}”` });
    }

    // "Do the names differ only by suffix?" was answered by comparing every pair
    // in the bucket, which on a large folder is hundreds of thousands of
    // comparisons per bucket. A spread sample answers the same question: if half
    // the names are near-identical, 32 of them will show it.
    const SAMPLE = 32;
    const sample: string[] = [];
    if (stems.length <= SAMPLE) sample.push(...stems);
    else {
      const step = (stems.length - 1) / (SAMPLE - 1);
      for (let i = 0; i < SAMPLE; i += 1) sample.push(stems[Math.round(i * step)]);
    }

    let similarPairs = 0;
    let pairs = 0;
    for (let i = 0; i < sample.length; i += 1) {
      for (let j = i + 1; j < sample.length; j += 1) {
        pairs += 1;
        if (similarity(sample[i], sample[j]) >= 60) similarPairs += 1;
      }
    }
    if (pairs > 0 && similarPairs / pairs >= 0.5) {
      signals.push({ kind: "stem", weight: 2, detail: "the file names differ only by suffix or version" });
    }

    const folders = [...new Set(bucket.map(relativeFolder))];
    if (folders.length === 1 && folders[0]) {
      signals.push({ kind: "folder", weight: 1, detail: `they all sit in ${folders[0]}` });
    }

    const days = bucket.map(dayValue).filter((value): value is number => value !== null);
    if (days.length >= 2) {
      const span = Math.max(...days) - Math.min(...days);
      if (span <= windowDays) signals.push({ kind: "time", weight: 1, detail: `modified within ${windowDays} days of each other` });
    }

    const neighbours = NEIGHBOURS[discipline] ?? [discipline];
    const compatible = bucket.filter((file) => {
      const own = disciplineOf(extOf(file.name));
      return own ? neighbours.includes(own) : false;
    }).length;
    if (compatible / bucket.length >= 0.75 && extensions.length >= 2) {
      signals.push({ kind: "extension", weight: 2, detail: `${extensions.slice(0, 4).join(", ")} all belong to ${discipline.toLowerCase()} work` });
    }

    // Two independent signals, and never only "they are in the same folder".
    const kinds = new Set(signals.map((signal) => signal.kind));
    if (kinds.size < 2) continue;
    if ([...kinds].every((kind) => kind === "folder")) continue;

    const score = signals.reduce((sum, signal) => sum + signal.weight, 0);
    if (score < minScore) continue;

    const label = key.charAt(0).toUpperCase() + key.slice(1);
    clusters.push({
      id: `proj-${key}`,
      label,
      key,
      files: [...bucket].sort((a, b) => a.name.localeCompare(b.name)),
      extensions,
      score,
      confidence: Math.min(1, Math.round((score / 10) * 100) / 100),
      signals,
      folders,
      scattered: folders.length > 1,
      discipline,
      destination: `Projects/${label}`,
      reason: `${bucket.length} files, ${extensions.length} kinds — ${signals.map((signal) => signal.detail).join("; ")}`,
    });
  }

  return clusters.sort((a, b) => b.score - a.score || b.files.length - a.files.length);
}

/** Clusters worth telling the user about: at least three files, spread around. */
export function scatteredProjects(clusters: ProjectCluster[]): ProjectCluster[] {
  return clusters.filter((cluster) => cluster.files.length >= 3 && cluster.scattered);
}
