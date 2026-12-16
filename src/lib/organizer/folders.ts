/**
 * Organising the folders themselves — and grouping the ones that belong together.
 *
 * Arranging files fixes what is *in* a folder; it leaves the folder where it was.
 * So a folder that has collected `sfx typo`, `sfx fx`, `sfx booms`, `renders` and
 * `client work` is still a flat pile — and the old "file everything by category"
 * pass made it worse: each folder was pushed into a generic bucket, the thing they
 * had in common (`SFX`) was dissolved, and the original container looked like it
 * had exploded.
 *
 * This planner works with the *group*, not just the folder:
 *
 *   strategy   container                     example
 *   ---------  ----------------------------  --------------------------------
 *   similar    the shared name stem          sfx typo + sfx fx + sfx booms → SFX/
 *   purpose    what the folder is for        foley + whooshes → Sound Effects/
 *   kind       the kind of files inside      renders + captures → Videos/
 *   year       the year it holds             2019 trip + old invoices → 2019/
 *
 * The rules that keep it from making a new mess:
 *
 *  - a folder is only grouped when a container already exists or at least two
 *    folders would join the same one;
 *  - a folder is never moved into itself, into its own child, or into a container
 *    that already has a folder of that name;
 *  - the folders the file plan writes into, protected folders (`.git`,
 *    `node_modules`, Windows…) and empty folders are never touched;
 *  - every candidate that stays put carries the human reason it stays, so the
 *    panel explains itself instead of silently doing nothing.
 *
 * Pure: the UI shows exactly the moves that will run.
 */

import { CATEGORY_BY_ID, categoryFolder, categoryOfFolderName, classify, normalizeFolderName, type CategoryId } from "./taxonomy";
import { isProtectedDirName, protectedSegment, protectionOf } from "./protected";
import { relFolder, type FolderTree } from "./tree";
import { isoDate } from "./structures";
import type { AppFile } from "./types";

/** How folders are grouped. */
export type FolderStrategy = "off" | "similar" | "purpose" | "kind" | "year";

export const FOLDER_STRATEGY_LABELS: Record<FolderStrategy, string> = {
  off: "Off",
  similar: "Similar",
  purpose: "Purpose",
  kind: "Kind",
  year: "Year",
};

/* ------------------------------------------------------------------ */
/* Purpose vocabulary                                                  */
/* ------------------------------------------------------------------ */

/**
 * What a folder is *for*, from the words in its name. This is the "fx / sfx /
 * foley / whoosh" problem: four folders, one purpose, no shared stem in the two
 * that matter, and a generic `Audio` bucket that helps nobody.
 */
const PURPOSES: { name: string; keywords: string[] }[] = [
  {
    name: "Sound Effects",
    keywords: ["sfx", "fx", "foley", "ambience", "ambient", "boom", "booms", "whoosh", "whooshes", "impact", "impacts", "riser", "risers", "transition", "transitions", "sound design", "sounds", "sound effects"],
  },
  {
    name: "Music",
    keywords: ["music", "stem", "stems", "mix", "mixes", "bounce", "bounces", "beat", "beats", "loop", "loops", "song", "songs", "track", "tracks", "score", "scores"],
  },
  {
    name: "Voice",
    keywords: ["voice", "vo", "vocal", "vocals", "dialog", "dialogue", "narration", "podcast", "interview", "interviews"],
  },
  {
    name: "Renders",
    keywords: ["render", "renders", "export", "exports", "final", "finals", "delivery", "deliverable", "deliverables", "approved"],
  },
  {
    name: "Footage",
    keywords: ["footage", "broll", "b-roll", "shot", "shots", "rushes", "clip", "clips", "record", "recording", "recordings", "capture", "captures", "screen recording", "screen recordings"],
  },
  {
    name: "Textures",
    keywords: ["texture", "textures", "material", "materials", "hdri", "hdris", "matcap", "matcaps", "albedo"],
  },
  {
    name: "References",
    keywords: ["ref", "refs", "reference", "references", "mood", "moodboard", "inspiration", "swipe", "swipes"],
  },
  {
    name: "Brand",
    keywords: ["brand", "branding", "logo", "logos", "identity", "guidelines"],
  },
  {
    name: "UI",
    keywords: ["ui", "ux", "wireframe", "wireframes", "mockup", "mockups", "screen", "screens", "prototype", "prototypes"],
  },
  {
    name: "Documentation",
    keywords: ["doc", "docs", "documentation", "manual", "manuals", "readme", "note", "notes", "spec", "specs"],
  },
  {
    name: "Business",
    keywords: ["client", "clients", "invoice", "invoices", "contract", "contracts", "brief", "briefs", "quote", "quotes", "proposal", "proposals"],
  },
  {
    name: "Assets",
    keywords: ["asset", "assets", "icon", "icons", "sprite", "sprites", "image", "images", "img", "photos", "graphics"],
  },
  {
    name: "Projects",
    keywords: ["project", "projects", "job", "jobs", "work", "works", "archive", "archives", "old", "backup", "backups"],
  },
];

/** Words that never make a good container on their own. */
const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "all", "new", "old", "my", "our", "copy", "final", "temp", "tmp", "misc",
  "stuff", "files", "file", "backup", "bak", "v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8", "v9", "vol", "version",
  "set", "part", "parts", "folder", "folders", "unfiled", "unsorted",
]);

const PURPOSE_BY_TOKEN: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const purpose of PURPOSES) {
    for (const keyword of purpose.keywords) map.set(keyword, purpose.name);
  }
  return map;
})();

const MULTIWORD_KEYWORDS = [...PURPOSE_BY_TOKEN.keys()]
  .filter((keyword) => keyword.includes(" "))
  .sort((a, b) => b.length - a.length);

/** `fx whooshes` → "Sound Effects". Null when the name says nothing about purpose. */
export function purposeOfFolderName(name: string): string | null {
  const key = normalizeFolderName(name);
  if (!key) return null;
  for (const keyword of MULTIWORD_KEYWORDS) {
    if (key.includes(keyword)) return PURPOSE_BY_TOKEN.get(keyword) ?? null;
  }
  for (const token of key.split(/\s+/)) {
    const hit = PURPOSE_BY_TOKEN.get(token) ?? PURPOSE_BY_TOKEN.get(token.replace(/s$/, ""));
    if (hit) return hit;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Candidates                                                          */
/* ------------------------------------------------------------------ */

export interface FolderCandidate {
  /** Path relative to the root, e.g. `sfx typo`. */
  rel: string;
  name: string;
  files: number;
  bytes: number;
  /** Dominant category, null when the contents are genuinely mixed. */
  category: CategoryId | null;
  /** Dominant year, null when it spans years or holds no dated file. */
  year: number | null;
  /** What the name says the folder is for, if anything. */
  purpose: string | null;
  /** Words in the name, lower-cased, minus stopwords and years. */
  tokens: string[];
  /** True when this folder (or a parent) receives files from the plan. */
  destination: boolean;
  /** True when the folder has subfolders of its own — a collection, not a leaf. */
  collection: boolean;
}

export interface FolderMove {
  from: string;
  /** New parent, relative to the root (`""` = top level, `SFX` = inside it). */
  to: string;
  /** Full destination path, e.g. `SFX/sfx typo`. */
  target: string;
  files: number;
  bytes: number;
  reason: string;
  status: "ok" | "skip";
  skip?: string;
}

export interface FolderGroup {
  /** The container the members join. */
  container: string;
  strategy: Exclude<FolderStrategy, "off">;
  members: string[];
  files: number;
  bytes: number;
  /** "shared name “sfx”", "4 folders that are all sound effects" */
  reason: string;
  /** True when the container already exists on disk. */
  existing: boolean;
}

export interface FolderPlan {
  moves: FolderMove[];
  groups: FolderGroup[];
}

function majority<T>(counts: Map<T, number>, total: number, threshold: number): T | null {
  let best: T | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  if (best === null || total === 0) return null;
  return bestCount / total >= threshold ? best : null;
}

function tokensOf(name: string): string[] {
  return normalizeFolderName(name)
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token) && !/^(19|20)\d{2}$/.test(token));
}

/**
 * Reads every top-level folder: how much it holds, what it mostly is, what it is
 * called. `collections` are the folders that have subfolders of their own.
 */
export function folderCandidates(
  files: AppFile[],
  root: string,
  tree: FolderTree,
  destinations: Set<string>,
): FolderCandidate[] {
  const buckets = new Map<
    string,
    { files: number; bytes: number; categories: Map<CategoryId, number>; years: Map<number, number>; dated: number }
  >();

  for (const file of files) {
    const rel = relFolder(file.path, root);
    const top = rel.split("/")[0] ?? "";
    if (!top) continue; // root-level files belong to no folder
    if (isProtectedDirName(top) || protectedSegment(top)) continue;
    const bucket = buckets.get(top) ?? { files: 0, bytes: 0, categories: new Map(), years: new Map(), dated: 0 };
    bucket.files += 1;
    bucket.bytes += file.size;
    const { category } = classify(file);
    bucket.categories.set(category, (bucket.categories.get(category) ?? 0) + 1);
    const day = isoDate(file);
    const year = Number(day.slice(0, 4));
    if (Number.isFinite(year) && year > 1970) {
      bucket.years.set(year, (bucket.years.get(year) ?? 0) + 1);
      bucket.dated += 1;
    }
    buckets.set(top, bucket);
  }

  // Every top-level directory, including empty ones and those whose files were
  // not scanned (a collection whose contents live deeper).
  const collections = new Set<string>();
  for (const node of tree.nodes.values()) {
    if (node.depth === 1) {
      if (isProtectedDirName(node.name) || protectedSegment(node.rel)) continue;
      if (!buckets.has(node.name)) {
        buckets.set(node.name, { files: 0, bytes: 0, categories: new Map(), years: new Map(), dated: 0 });
      }
    } else if (node.depth > 1) {
      const top = node.rel.split("/")[0];
      if (top) collections.add(top.toLowerCase());
    }
  }

  return [...buckets.entries()]
    .map(([name, bucket]) => ({
      rel: name,
      name,
      files: bucket.files,
      bytes: bucket.bytes,
      category: majority(bucket.categories, bucket.files, 0.6),
      year: majority(bucket.years, bucket.dated, 0.6),
      purpose: purposeOfFolderName(name),
      tokens: tokensOf(name),
      destination: [...destinations].some((target) => target.toLowerCase() === name.toLowerCase()),
      collection: collections.has(name.toLowerCase()),
    }))
    .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));
}

/* ------------------------------------------------------------------ */
/* Planning                                                            */
/* ------------------------------------------------------------------ */

export interface FolderPlanOptions {
  strategy: FolderStrategy;
  /** Top-level folders the file plan writes into — never moved. */
  destinations: Set<string>;
  /** Lower-cased names of the folders that already exist at the top level. */
  existing: Set<string>;
  /**
   * v2.5 — the user's own protections. Returns the reason a top-level folder
   * must not be moved (itself or its contents), or null.
   */
  isProtected?: (rel: string) => string | null;
}

/**
 * The casing a container should take: what the person actually typed, except for
 * short lower-case stems, which are acronyms — `sfx`, `fx`, `vo`, `ui` read as
 * `SFX`, `FX`, `VO`, `UI`.
 */
function containerCasing(candidates: FolderCandidate[], stem: string): string {
  let original: string | null = null;
  for (const candidate of candidates) {
    for (const word of candidate.name.split(/[\s._-]+/)) {
      if (word.toLowerCase() === stem.toLowerCase()) {
        original = word;
        break;
      }
    }
    if (original) break;
  }
  if (original && original.length <= 4 && original === original.toLowerCase()) return original.toUpperCase();
  if (original) return original;
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

/** The name stem shared by these folders, if they share one. */
function sharedStem(candidates: FolderCandidate[]): string | null {
  if (candidates.length < 2) return null;
  const counts = new Map<string, { count: number; originals: string[] }>();
  for (const candidate of candidates) {
    for (const token of new Set(candidate.tokens)) {
      const entry = counts.get(token) ?? { count: 0, originals: [] };
      entry.count += 1;
      entry.originals.push(candidate.name);
      counts.set(token, entry);
    }
  }
  const shared = [...counts.entries()]
    .filter(([, entry]) => entry.count >= 2)
    .sort((a, b) => b[1].count - a[1].count || b[0].length - a[0].length);
  if (shared.length === 0) return null;
  // A stem that is also a purpose word makes a better container name ("assets"
  // → Assets, "sfx" → Sound Effects). Handled by the purpose strategy; here we
  // keep what the person actually typed.
  return shared[0][0];
}

/**
 * Plans the folder moves for a strategy. Every candidate appears in the result —
 * the ones that stay put carry `status: "skip"` and the reason.
 */
export function planFolderMoves(
  files: AppFile[],
  root: string,
  tree: FolderTree,
  options: FolderPlanOptions,
): FolderPlan {
  if (options.strategy === "off") return { moves: [], groups: [] };

  const found = folderCandidates(files, root, tree, options.destinations);
  const candidates: FolderCandidate[] = [];
  const protectedCandidates: { candidate: FolderCandidate; reason: string }[] = [];
  for (const candidate of found) {
    const reason = options.isProtected?.(candidate.rel) ?? null;
    if (reason) protectedCandidates.push({ candidate, reason });
    else candidates.push(candidate);
  }

  // A category container that already exists, whatever it is called: photos
  // belong in `Camera Roll` if that is the name the person chose.
  const containerByCategory = new Map<CategoryId, string>();
  const bestContainer = new Map<CategoryId, number>();
  for (const node of tree.nodes.values()) {
    if (node.depth !== 1) continue;
    const category = categoryOfFolderName(node.name);
    if (!category) continue;
    const seen = bestContainer.get(category) ?? -1;
    if (node.files >= seen) {
      bestContainer.set(category, node.files);
      containerByCategory.set(category, node.name);
    }
  }

  const existingLower = new Set([...options.existing].map((name) => name.toLowerCase()));
  const categoryContainerNames = new Set([...containerByCategory.values()].map((name) => name.toLowerCase()));

  /* ---- 1. where each folder wants to go ---------------------------- */

  const skip = (candidate: FolderCandidate, reason: string): FolderMove => ({
    from: candidate.rel,
    to: "",
    target: candidate.rel,
    files: candidate.files,
    bytes: candidate.bytes,
    reason: "stays put",
    status: "skip",
    skip: reason,
  });

  interface Intent {
    candidate: FolderCandidate;
    container: string;
    reason: string;
  }
  const intents: Intent[] = [];
  const moves: FolderMove[] = [];
  for (const entry of protectedCandidates) moves.push(skip(entry.candidate, entry.reason));

  for (const candidate of candidates) {
    if (candidate.destination) {
      moves.push(skip(candidate, "receives files from this plan"));
      continue;
    }
    if (candidate.files === 0) {
      moves.push(skip(candidate, candidate.collection ? "empty collection" : "empty"));
      continue;
    }
    const protectedFile = protectionOf({ name: candidate.name, ext: "" }, candidate.rel);
    if (protectedFile) {
      moves.push(skip(candidate, protectedFile.reason));
      continue;
    }
    // A container is a container: `Images`, `Camera Roll`, `Videos` never move
    // into a category of their own name.
    const ownCategory = categoryOfFolderName(candidate.name);
    if (ownCategory && options.strategy === "kind") {
      moves.push(skip(candidate, `already a ${CATEGORY_BY_ID[ownCategory].noun} folder`));
      continue;
    }

    let container: string | null = null;
    let reason = "";

    if (options.strategy === "kind") {
      if (!candidate.category) {
        moves.push(skip(candidate, "too mixed to name"));
        continue;
      }
      if (candidate.category === "other") {
        moves.push(skip(candidate, "no recognisable contents"));
        continue;
      }
      container = containerByCategory.get(candidate.category) ?? categoryFolder(candidate.category);
      reason = `mostly ${CATEGORY_BY_ID[candidate.category].noun} files`;
    } else if (options.strategy === "purpose") {
      container = candidate.purpose;
      reason = candidate.purpose ? `“${candidate.name}” is ${candidate.purpose.toLowerCase()} work` : "";
      if (!container) {
        moves.push(skip(candidate, "its name says nothing about purpose"));
        continue;
      }
    } else if (options.strategy === "year") {
      const yearInName = /(19|20)\d{2}/.exec(candidate.name)?.[0];
      const year = candidate.year ?? (yearInName ? Number(yearInName) : null);
      if (!year) {
        moves.push(skip(candidate, "no clear year"));
        continue;
      }
      container = String(year);
      reason = `contents are from ${year}`;
    }

    if (!container) {
      // `similar` is decided by the group, below.
      intents.push({ candidate, container: "", reason: "" });
      continue;
    }
    if (container.toLowerCase() === candidate.name.toLowerCase()) {
      // The folder *is* the container (an `SFX` folder among sfx-* folders).
      moves.push(skip(candidate, "is the container"));
      continue;
    }
    intents.push({ candidate, container, reason });
  }

  /* ---- 2. similarity: folders that share a name stem ---------------- */

  if (options.strategy === "similar") {
    const pool = intents.filter((intent) => intent.container === "").map((intent) => intent.candidate);
    const remaining = [...pool];
    while (remaining.length > 1) {
      // Grow a group from each seed: everything that shares a stem with it.
      const seed = remaining[0];
      const cluster = remaining.filter(
        (candidate) =>
          candidate !== seed &&
          candidate.tokens.some((token) => seed.tokens.includes(token) && token.length >= 3),
      );
      if (cluster.length === 0) {
        remaining.shift();
        continue;
      }
      const members = [seed, ...cluster];
      const stem = sharedStem(members);
      if (!stem) {
        remaining.shift();
        continue;
      }
      const container = containerCasing(members, stem);
      for (const candidate of members) {
        const intent = intents.find((entry) => entry.candidate === candidate)!;
        intent.container = container;
        intent.reason = `shared name “${stem}”`;
      }
      for (const candidate of members) {
        const index = remaining.indexOf(candidate);
        if (index >= 0) remaining.splice(index, 1);
      }
    }
    // Anything left over has no relations.
    for (const intent of intents) {
      if (!intent.container) {
        moves.push(skip(intent.candidate, "shares no name with another folder"));
      }
    }
  } else {
    for (const intent of intents) {
      if (!intent.container) moves.push(skip(intent.candidate, "no container"));
    }
  }

  /* ---- 3. group, then decide what is worth a layer ------------------ */

  const groups = new Map<string, Intent[]>();
  for (const intent of intents) {
    if (!intent.container) continue;
    const key = intent.container.toLowerCase();
    const list = groups.get(key) ?? [];
    list.push(intent);
    groups.set(key, list);
  }

  const resultGroups: FolderGroup[] = [];

  for (const [key, members] of groups) {
    // An existing container keeps its own spelling — `sfx` stays `sfx`, and the
    // moves point at that folder rather than at a new `SFX`.
    const existingNode = [...tree.nodes.values()].find((node) => node.depth === 1 && node.name.toLowerCase() === key);
    const container = (options.strategy === "similar" ? existingNode?.name : undefined) ?? members[0].container;
    const containerExists =
      existingLower.has(key) || categoryContainerNames.has(key) || members.some((member) => member.candidate.name.toLowerCase() === key);

    if (members.length < 2 && !containerExists) {
      for (const member of members) {
        moves.push(
          skip(member.candidate, `alone in “${container}” — a layer for one folder is clutter`),
        );
      }
      continue;
    }

    const clean: Intent[] = [];
    for (const member of members) {
      const { candidate } = member;
      if (candidate.name.toLowerCase() === key) {
        moves.push(skip(candidate, "is the container"));
        continue;
      }
      if (key === candidate.rel.toLowerCase() || key.startsWith(`${candidate.rel.toLowerCase()}/`)) {
        moves.push(skip(candidate, "already there"));
        continue;
      }
      if (existingLower.has(`${key}/${candidate.name.toLowerCase()}`)) {
        moves.push(skip(candidate, "a folder with that name is already there"));
        continue;
      }
      clean.push(member);
    }
    if (clean.length === 0) continue;

    const files = clean.reduce((sum, member) => sum + member.candidate.files, 0);
    const bytes = clean.reduce((sum, member) => sum + member.candidate.bytes, 0);
    resultGroups.push({
      container,
      strategy: options.strategy,
      members: clean.map((member) => member.candidate.rel),
      files,
      bytes,
      reason: clean[0].reason || `related folders`,
      existing: containerExists,
    });

    for (const member of clean) {
      moves.push({
        from: member.candidate.rel,
        to: container,
        target: `${container}/${member.candidate.rel}`,
        files: member.candidate.files,
        bytes: member.candidate.bytes,
        reason: member.reason,
        status: "ok",
      });
    }
  }

  moves.sort((a, b) => Number(b.status === "ok") - Number(a.status === "ok") || b.files - a.files);
  resultGroups.sort((a, b) => b.files - a.files || a.container.localeCompare(b.container));
  return { moves, groups: resultGroups };
}

/** The moves that will actually run. */
export function runnableFolderMoves(plan: FolderPlan | FolderMove[]): FolderMove[] {
  const moves = Array.isArray(plan) ? plan : plan.moves;
  return moves.filter((move) => move.status === "ok");
}


/**
 * Top-level folders that this run emptied — the husks left behind when their
 * files moved elsewhere. They are offered to `prune_empty_folders`, which only
 * removes directories that really are empty, and puts them in the Recycle Bin.
 */
export function emptiedFolders(
  before: AppFile[],
  after: AppFile[],
  root: string,
  movedFrom: Set<string>,
): string[] {
  const stillUsed = new Set<string>();
  for (const file of after) {
    const top = relFolder(file.path, root).split("/")[0] ?? "";
    if (top) stillUsed.add(top.toLowerCase());
  }
  const emptied: string[] = [];
  for (const file of before) {
    const top = relFolder(file.path, root).split("/")[0] ?? "";
    if (!top) continue;
    if (!movedFrom.has(file.id)) continue;
    if (stillUsed.has(top.toLowerCase())) continue;
    if (isProtectedDirName(top) || protectedSegment(top)) continue;
    if (!emptied.some((name) => name.toLowerCase() === top.toLowerCase())) emptied.push(top);
  }
  return emptied;
}
