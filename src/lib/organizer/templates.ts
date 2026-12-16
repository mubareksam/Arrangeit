/**
 * Structure learning — the shape *this* person files things in.
 *
 * Habits in `memory.ts` answer one question (where do `.pdf` files go). They
 * cannot express "2024 / Acme / Invoices", and that is the shape most messy
 * folders are actually trying to be. This module reads that shape from two
 * places and writes it down:
 *
 *   1. **what the user organised** — the folder paths a person already built
 *      themselves (Learn from this folder), or the destinations they confirmed
 *      in past runs;
 *   2. **what came out of it** — a frequency table of dimensions per level.
 *
 *   levels:   ["year", "client", "role"]        ← 2024 / Acme / Invoices
 *   naming:   { numericPrefix, titleCase }
 *   confidence: how many of the analysed paths follow the pattern
 *
 * Application is a pure mapping from file → folder path. A level that cannot be
 * resolved for a file is skipped, never invented, so a template can describe six
 * levels and still only create the folders that receive files (Feature 5).
 */

import type { AppFile } from "./types";

/* Small local helpers: this module is imported by the engine, so it must not
   import the engine back. */

const extOf = (name: string) => (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "");

const yearOf = (file: AppFile) => {
  const year = Number((file.modified ?? "").slice(0, 4));
  if (Number.isFinite(year) && year > 1970) return String(year);
  const inName = /(19|20)\d{2}/.exec(file.name)?.[0];
  return inName ?? "Undated";
};

export type TemplateLevel =
  | "year"
  | "month"
  | "client"
  | "project"
  | "role"
  | "discipline"
  | "status"
  | "label";

export interface StructureTemplate {
  id: string;
  name: string;
  levels: TemplateLevel[];
  /** Literal folder names for `label` levels, aligned with `levels`. */
  literals?: string[];
  naming: { numericPrefix: boolean; titleCase: boolean };
  /** 0–1: share of the analysed paths that follow this shape. */
  confidence: number;
  /** How many paths (or moves) support it. */
  sampleCount: number;
  source: "learned" | "manual";
  createdAt: string;
  /** Folders the user insists on even when they would stay empty. */
  forceFolders?: string[];
}

export const LEVEL_LABEL: Record<TemplateLevel, string> = {
  year: "Year",
  month: "Month",
  client: "Client",
  project: "Project",
  role: "Role",
  discipline: "Discipline",
  status: "Status",
  label: "Folder",
};

export function describeTemplate(template: StructureTemplate): string {
  return template.levels.map((level) => LEVEL_LABEL[level] ?? level).join(" → ");
}

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

const YEAR = /^(19|20)\d{2}$/;
const MONTH = /^(0?[1-9]|1[0-2])$/;

const STATUS_WORDS: Record<string, string> = {
  final: "Final",
  finals: "Final",
  approved: "Final",
  delivered: "Final",
  locked: "Final",
  working: "Working",
  wip: "Working",
  draft: "Working",
  drafts: "Working",
  revisions: "Working",
  archive: "Archive",
  archived: "Archive",
  old: "Archive",
  trash: "Archive",
};

const ROLE_WORDS: Record<string, string> = {
  invoice: "Invoices",
  invoices: "Invoices",
  bill: "Invoices",
  bills: "Invoices",
  receipt: "Receipts",
  receipts: "Receipts",
  contract: "Contracts",
  contracts: "Contracts",
  agreement: "Contracts",
  agreements: "Contracts",
  proposal: "Proposals",
  proposals: "Proposals",
  quote: "Proposals",
  quotes: "Proposals",
  brief: "Briefs",
  briefs: "Briefs",
  deliverable: "Deliverables",
  deliverables: "Deliverables",
  export: "Exports",
  exports: "Exports",
  render: "Renders",
  renders: "Renders",
  asset: "Assets",
  assets: "Assets",
  logo: "Brand",
  logos: "Brand",
  brand: "Brand",
  font: "Fonts",
  fonts: "Fonts",
  footage: "Footage",
  clip: "Footage",
  clips: "Footage",
  stem: "Stems",
  stems: "Stems",
  master: "Masters",
  masters: "Masters",
  bounce: "Bounces",
  bounces: "Bounces",
  photo: "Photos",
  photos: "Photos",
  screenshot: "Screenshots",
  screenshots: "Screenshots",
  reference: "References",
  references: "References",
  ref: "References",
  refs: "References",
  test: "Tests",
  tests: "Tests",
  script: "Scripts",
  scripts: "Scripts",
  doc: "Docs",
  docs: "Docs",
  document: "Docs",
  documents: "Docs",
  README: "Docs",
};

const DISCIPLINE_WORDS: Record<string, string> = {
  video: "Video",
  videos: "Video",
  audio: "Audio",
  music: "Audio",
  sound: "Audio",
  image: "Images",
  images: "Images",
  picture: "Images",
  pictures: "Images",
  design: "Design",
  designs: "Design",
  graphic: "Design",
  graphics: "Design",
  code: "Code",
  source: "Code",
  src: "Code",
  model: "3D",
  models: "3D",
  "3d": "3D",
  document: "Documents",
  documents: "Documents",
  paperwork: "Documents",
  archive: "Archives",
  archives: "Archives",
  installer: "Installers",
  installers: "Installers",
  project: "Projects",
  projects: "Projects",
};

const ROLE_OF_EXT: Record<string, string> = {
  invoice: "Invoices",
  receipt: "Receipts",
  contract: "Contracts",
  proposal: "Proposals",
  brief: "Briefs",
  report: "Reports",
};

const DISCIPLINE_OF_KIND: Record<string, string> = {
  image: "Images",
  video: "Video",
  audio: "Audio",
  document: "Documents",
  code: "Code",
  archive: "Archives",
  other: "Other",
};

const ROLE_OF_KIND: Record<string, string> = {
  image: "Images",
  video: "Video",
  audio: "Audio",
  document: "Documents",
  code: "Code",
  archive: "Archives",
  other: "Other",
};

/** Extension → which disciplines it comfortably belongs to. */
const EXT_DISCIPLINE: Record<string, string[]> = {
  psd: ["Design", "Images"],
  ai: ["Design"],
  indd: ["Design"],
  sketch: ["Design"],
  fig: ["Design"],
  xd: ["Design"],
  png: ["Images", "Design"],
  jpg: ["Images"],
  jpeg: ["Images"],
  tif: ["Images"],
  tiff: ["Images"],
  webp: ["Images"],
  heic: ["Images"],
  mp4: ["Video"],
  mov: ["Video"],
  mkv: ["Video"],
  prproj: ["Video"],
  aep: ["Video"],
  drp: ["Video"],
  wav: ["Audio"],
  mp3: ["Audio"],
  flac: ["Audio"],
  m4a: ["Audio"],
  als: ["Audio"],
  flp: ["Audio"],
  band: ["Audio"],
  pdf: ["Documents", "Design"],
  docx: ["Documents"],
  doc: ["Documents"],
  xlsx: ["Documents"],
  pptx: ["Documents"],
  csv: ["Documents"],
  blend: ["3D"],
  fbx: ["3D"],
  obj: ["3D"],
  glb: ["3D"],
  c4d: ["3D"],
  ts: ["Code"],
  tsx: ["Code"],
  js: ["Code"],
  py: ["Code"],
  rs: ["Code"],
  zip: ["Archives"],
  rar: ["Archives"],
  "7z": ["Archives"],
  exe: ["Installers"],
  msi: ["Installers"],
};

/* ------------------------------------------------------------------ */
/* Reading a path                                                      */
/* ------------------------------------------------------------------ */

const keyword = (word: string, table: Record<string, string>): string | null => table[word] ?? null;

/**
 * What a single folder name means. `index` and `depth` are used for the two
 * context-sensitive cases: a month only counts after a year, and an unknown
 * word between a year and a role is almost always the client.
 */
export function dimensionOf(segment: string, index: number, depth: number, previous: TemplateLevel | null): TemplateLevel {
  const clean = segment.replace(/^\d{1,2}[_.-]\s*/, "").trim();
  const key = clean.toLowerCase();

  if (YEAR.test(key)) return "year";
  if (MONTH.test(key) && (previous === "year" || (index === 1 && depth > 2 && YEAR.test(segment)))) return "month";
  if (keyword(key, STATUS_WORDS)) return "status";
  if (keyword(key, ROLE_WORDS)) return "role";
  if (keyword(key, DISCIPLINE_WORDS)) return "discipline";
  // Week/day buckets are dates too.
  if (/^\d{4}[-_]\d{2}/.test(key)) return "month";
  if (index === 1 && depth >= 3) return "client";
  if (/^[A-Z][\w&'-]+$/.test(clean) && index <= 2) return "client";
  return "label";
}

/** `2024/Acme/Invoices` → `["year","client","role"]`, with the literal slot kept. */
export function readPath(path: string): { levels: TemplateLevel[]; literals: string[] } {
  const segments = path
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const levels: TemplateLevel[] = [];
  const literals: string[] = [];
  segments.forEach((segment, index) => {
    const previous = levels.length > 0 ? levels[levels.length - 1] : null;
    const level = dimensionOf(segment, index, segments.length, previous);
    levels.push(level);
    if (level === "label") literals.push(segment);
  });
  return { levels, literals };
}

/* ------------------------------------------------------------------ */
/* Learning                                                            */
/* ------------------------------------------------------------------ */

export interface LearnOptions {
  /** Name shown in the template list. */
  name?: string;
  source?: StructureTemplate["source"];
  /** Drop the shallowest level when every path shares it (the container). */
  dropCommonRoot?: boolean;
}

/**
 * Infers a template from paths the user built. Frequency, not intelligence:
 * the dimension that appears at a level in most paths wins, and confidence is
 * the share of paths that follow the whole shape.
 */
export function learnTemplate(paths: string[], options: LearnOptions = {}): StructureTemplate | null {
  const clean = paths
    .map((path) => path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""))
    .filter(Boolean);
  if (clean.length < 2) return null;

  let rows = clean.map((path) => path.split("/")).filter((row) => row.length >= 1);

  // Paths of different depths describe different things. Learn from the depth
  // most of them share, so one deep branch cannot invent levels for the rest.
  const byDepth = new Map<number, string[][]>();
  for (const row of rows) {
    const bucket = byDepth.get(row.length) ?? [];
    bucket.push(row);
    byDepth.set(row.length, bucket);
  }
  const best = [...byDepth.entries()].sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0];
  if (!best || best[0] < 2 || best[1].length < 3) return null;
  rows = best[1];

  // A first segment most paths share is the container ("Clients/…"), not a level.
  if (options.dropCommonRoot !== false && rows[0].length > 2) {
    const first = rows[0][0].toLowerCase();
    const shared = rows.filter((row) => row[0].toLowerCase() === first).length;
    if (shared / rows.length >= 0.75) {
      for (const row of rows) row.shift();
    }
  }
  const depth = Math.min(3, Math.max(...rows.map((row) => row.length)));
  if (depth < 2) return null;

  const SEMANTIC: TemplateLevel[] = ["year", "month", "status", "role", "discipline"];
  const levels: TemplateLevel[] = [];
  const literals: string[] = [];
  let previous: TemplateLevel | null = null;
  for (let index = 0; index < depth; index += 1) {
    const votes = new Map<TemplateLevel, number>();
    const literalVotes = new Map<string, number>();
    const values: string[] = [];
    for (const row of rows) {
      const segment = row[index];
      if (!segment) continue;
      values.push(segment);
      const level = dimensionOf(segment, index, depth, previous);
      votes.set(level, (votes.get(level) ?? 0) + 1);
      if (level === "label") literalVotes.set(segment, (literalVotes.get(segment) ?? 0) + 1);
    }
    const winner = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!winner) break;

    // How varied is this level? A handful of repeated values is a category the
    // user chose ("Images", "Media"); a different value on almost every path is a
    // name ("Acme", "Beta"). Frequency decides — not the shape of the word.
    const distinct = new Set(values.map((value) => value.toLowerCase())).size;
    const variety = values.length > 0 ? distinct / values.length : 1;
    const [semanticWinner, semanticCount] = winner;
    const semanticShare = semanticCount / rows.length;

    if (SEMANTIC.includes(semanticWinner) && semanticShare >= 0.5) {
      levels.push(semanticWinner);
      if (semanticWinner === "label") {
        literals.push([...literalVotes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "");
      }
    } else if (variety <= 0.34) {
      // Few distinct values: a category, not a client name. No literal — a
      // category level must not invent a folder it has not seen.
      levels.push("label");
      literals.push("");
    } else if (semanticShare >= 0.5) {
      levels.push(semanticWinner);
    } else {
      levels.push(index === 1 ? "client" : "project");
    }
    previous = levels[levels.length - 1];
  }

  if (levels.length < 2) return null;

  // Confidence: how many paths actually follow the shape we inferred.
  let support = 0;
  for (const row of rows) {
    let ok = true;
    let prev: TemplateLevel | null = null;
    for (let index = 0; index < levels.length; index += 1) {
      const segment = row[index];
      if (!segment) {
        ok = false;
        break;
      }
      const level = dimensionOf(segment, index, levels.length, prev);
      const literalLevel = levels[index] === "label" && !literals[index];
      if (level !== levels[index] && !literalLevel && !(levels[index] === "label" && level !== "year")) {
        ok = false;
        break;
      }
      prev = level;
    }
    if (ok) support += 1;
  }

  const uniqueRoles = new Set(levels);
  if (uniqueRoles.size < 2) return null;
  // Two arbitrary layers of the user's own names is not a reusable shape.
  if (!levels.some((level) => SEMANTIC.includes(level) || (level === "label" && literals[levels.indexOf(level)]))) return null;

  return {
    id: `tpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: options.name ?? `${levels.map((level) => LEVEL_LABEL[level]).join(" / ")}`,
    levels,
    literals: literals.length > 0 ? literals : undefined,
    naming: { numericPrefix: false, titleCase: true },
    confidence: Math.round((support / rows.length) * 100) / 100,
    sampleCount: rows.length,
    source: options.source ?? "learned",
    createdAt: new Date().toISOString(),
  };
}

/** The learner behind "Learn from this folder". */
export function learnFromFolders(folders: string[], options: LearnOptions = {}): StructureTemplate | null {
  return learnTemplate(folders, options);
}

/* ------------------------------------------------------------------ */
/* Applying                                                            */
/* ------------------------------------------------------------------ */

/** `acme_brief.pdf` → `Acme`. The first word that is not a role, a date or a version. */
export function projectKeyOf(file: AppFile): string {
  const stem = file.name
    .slice(0, Math.max(0, file.name.length - (file.ext ? file.ext.length + 1 : 0)))
    .toLowerCase()
    .replace(/[_\-.]+/g, " ")
    .replace(/\b(copy|final|v\d+|rev\d*|\d{4}|\d{1,2})\b/g, " ")
    .trim();
  const words = stem.split(/\s+/).filter(Boolean);
  const meaningful = words.filter((word) => !ROLE_WORDS[word] && !DISCIPLINE_WORDS[word] && !STATUS_WORDS[word] && word.length >= 2);
  const first = meaningful[0] ?? words[0] ?? "";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
}

function roleOf(file: AppFile): string {
  const words = file.name
    .toLowerCase()
    .replace(extOf(file.name), "")
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const word of words) {
    if (ROLE_OF_EXT[word]) return ROLE_OF_EXT[word];
    if (ROLE_WORDS[word]) return ROLE_WORDS[word];
  }
  return ROLE_OF_KIND[file.kind] ?? "Files";
}

function statusOf(file: AppFile): string {
  const lower = file.name.toLowerCase();
  if (/\b(final|finale|approved|delivered|locked|master)\b/.test(lower)) return "Final";
  if (/\b(wip|draft|working|revision|rev\d*|v\d+)\b/.test(lower)) return "Working";
  return "Working";
}

function segmentFor(level: TemplateLevel, file: AppFile, template: StructureTemplate, index: number): string | null {
  switch (level) {
    case "year":
      return yearOf(file).slice(0, 4);
    case "month": {
      const iso = file.modified ?? "";
      const month = Number(iso.slice(5, 7));
      if (!Number.isFinite(month) || month < 1 || month > 12) return null;
      return String(month).padStart(2, "0");
    }
    case "client":
    case "project":
      return projectKeyOf(file) || null;
    case "role": {
      const role = roleOf(file);
      return template.naming.titleCase ? role : role.toLowerCase();
    }
    case "discipline":
      return DISCIPLINE_OF_KIND[file.kind] ?? "Other";
    case "status":
      return statusOf(file);
    case "label":
      return template.literals?.[index] || null;
    default:
      return null;
  }
}

export interface ApplyTemplateResult {
  /** file id → relative folder. Missing files resolve to nothing at all. */
  folders: Map<string, string>;
  /** Levels that were dropped for at least one file, with the reason. */
  dropped: { level: TemplateLevel; reason: string }[];
}

/**
 * Maps files onto the template's levels. Unresolvable levels are dropped for
 * that file — a template describes the shape, it does not force empty folders.
 */
export function applyTemplate(files: AppFile[], template: StructureTemplate): ApplyTemplateResult {
  const folders = new Map<string, string>();
  const dropped = new Map<TemplateLevel, string>();

  for (const file of files) {
    const segments: string[] = [];
    template.levels.forEach((level, index) => {
      const segment = segmentFor(level, file, template, index);
      if (!segment) {
        dropped.set(level, `${LEVEL_LABEL[level]} could not be read from this file`);
        return;
      }
      // Two levels that would repeat ("Acme/Acme") collapse.
      if (segments.length > 0 && segments[segments.length - 1].toLowerCase() === segment.toLowerCase()) return;
      segments.push(template.naming.numericPrefix && segments.length === 1 ? `${String(index + 1).padStart(2, "0")} ${segment}` : segment);
    });
    if (segments.length === 0) continue;
    folders.set(file.id, segments.join("/"));
  }

  return { folders, dropped: [...dropped.entries()].map(([level, reason]) => ({ level, reason })) };
}

/** The extensions a discipline tends to hold — used by `projects.ts` too. */
export function disciplineOfExtension(ext: string): string[] {
  return EXT_DISCIPLINE[ext] ?? [];
}
