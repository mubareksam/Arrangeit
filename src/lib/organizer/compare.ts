/**
 * Comparing two folders — "are these the same thing?"
 *
 * This is the question a duplicate checker answers badly, because the interesting
 * cases are not byte-identical files:
 *
 *   - a folder that exists on both sides and holds the same files (a mirror),
 *   - the same files arranged differently (`Photos/2019/` vs `Photos/Holiday/`),
 *   - a folder that holds everything the other one holds *plus* more,
 *   - files that must be copies even though they are not byte-identical
 *     (re-saved, re-encoded, renamed) — with the reason spelled out,
 *   - and the dangerous case: the same name on both sides holding *different*
 *     files, which a naive sync would happily overwrite.
 *
 * Everything here is pure: two file lists in, a report out. The UI adds nothing
 * to the judgement, and the tests can assert it exactly.
 */

import type { AppFile } from "./types";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type PairVerdict = "exact" | "same-content" | "probable" | "conflict";

/** Which evidence produced the verdict. Shown to the user, so keep it readable. */
export type CompareSignal = "hash" | "name" | "size" | "frame" | "duration" | "folder";

export interface CompareReason {
  kind: CompareSignal;
  text: string;
}

export interface FilePair {
  id: string;
  left: AppFile;
  right: AppFile;
  verdict: PairVerdict;
  /** 0–100. `exact` is always 100. */
  confidence: number;
  reasons: CompareReason[];
  /** The copy sits in a different relative folder on the right side. */
  rearranged: boolean;
  leftFolder: string;
  rightFolder: string;
}

export type FolderVerdict = "mirror" | "rearranged" | "superset" | "subset" | "different";

export interface FolderMatch {
  id: string;
  left: string;
  right: string;
  verdict: FolderVerdict;
  leftFiles: number;
  rightFiles: number;
  /** Share of the smaller side's content found on the other side, 0–1. */
  overlap: number;
  note: string;
}

export interface CompareStats {
  leftFiles: number;
  rightFiles: number;
  exact: number;
  sameContent: number;
  probable: number;
  conflicts: number;
  leftOnly: number;
  rightOnly: number;
  /** Bytes that would leave the disk if the right side won. */
  reclaimableKeepLeft: number;
  /** Bytes that would leave the disk if the left side won. */
  reclaimableKeepRight: number;
  /** False when neither side carried hashes: verdicts then rest on name and size. */
  hashed: boolean;
}

export interface CompareReport {
  pairs: FilePair[];
  leftOnly: AppFile[];
  rightOnly: AppFile[];
  folders: FolderMatch[];
  stats: CompareStats;
  /** One sentence the UI can show above the table. */
  headline: string;
}

export interface CompareOptions {
  /** Name-similarity floor for "probable copy" without a hash (default 80). */
  fuzzy?: number;
  /** Ignore files smaller than this when pairing (default 0). */
  minSize?: number;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/**
 * One spelling per folder.
 *
 * A folder arrives from three places — the dropdown built from the scan, the
 * Windows picker, and the "recent folders" list — and they do not agree: the
 * picker may hand back `C:\Backup\` with a trailing separator, forward slashes,
 * or a verbatim `\\?\C:\…` path for anything long. Two spellings of one folder
 * compare as two folders, and a `<select>` whose value matches no option
 * silently displays the *first* option instead — which is how "it picked the
 * wrong folder" happens without anyone picking anything wrong.
 *
 * This returns the canonical spelling, used both for comparison and for display.
 * Case is preserved on purpose: Windows ignores it, but showing the user the
 * case they chose is the honest thing to do, so callers compare with `sameRoot`.
 */
export function normalizeRoot(path: string): string {
  let text = (path ?? "").trim().replace(/\//g, "\\");
  if (!text) return "";

  // Verbatim prefixes are for the OS, never for the UI.
  if (/^\\\\\?\\UNC\\/i.test(text)) text = `\\\\${text.slice(8)}`;
  else if (text.startsWith("\\\\?\\")) text = text.slice(4);

  const unc = text.startsWith("\\\\");
  const body = (unc ? text.slice(2) : text).replace(/\\{2,}/g, "\\");

  // `C:\` and `\\server\share` are already as short as they get.
  if (body.length <= 3) return unc ? `\\\\${body}` : body;
  const trimmed = body.replace(/\\+$/, "");
  return unc ? `\\\\${trimmed}` : trimmed;
}

/** The same folder, whatever the picker called it? */
export function sameRoot(a: string, b: string): boolean {
  return normalizeRoot(a).toLowerCase() === normalizeRoot(b).toLowerCase();
}

/** `C:\Root\Photos\2019\a.jpg` + `C:\Root` → `Photos/2019`. */
export function relativeFolder(path: string, root: string): string {
  const normalized = path.replace(/\\/g, "/");
  const base = root.replace(/\\/g, "/").replace(/\/+$/, "");
  if (base && normalized.toLowerCase().startsWith(`${base.toLowerCase()}/`)) {
    const rest = normalized.slice(base.length + 1);
    const parts = rest.split("/");
    parts.pop();
    return parts.join("/");
  }
  const parts = normalized.split("/");
  parts.pop();
  return parts.slice(-2).join("/");
}

const stemOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

/** Strips copy markers so `report (2).pdf` and `report.pdf` count as the same name. */
export function compareStem(name: string): string {
  return stemOf(name)
    .toLowerCase()
    .replace(/\((?:copy|copie|\d+)\)/g, " ")
    .replace(/\[(?:copy|copie|\d+)\]/g, " ")
    .replace(/\b(copy|copie)\b/g, " ")
    .replace(/[\s._-]+/g, " ")
    .trim();
}

function dice(a: string, b: string): number {
  if (a === b) return 100;
  const grams = (value: string): Set<string> => {
    const set = new Set<string>();
    for (let index = 0; index < value.length - 1; index += 1) set.add(value.slice(index, index + 2));
    return set;
  };
  const first = grams(a);
  const second = grams(b);
  if (first.size === 0 || second.size === 0) return 0;
  let shared = 0;
  for (const gram of first) if (second.has(gram)) shared += 1;
  return Math.round((200 * shared) / (first.size + second.size));
}

const sizeRatio = (a: number, b: number): number => {
  if (a <= 0 || b <= 0) return a === b ? 1 : Infinity;
  return Math.max(a, b) / Math.min(a, b);
};

/**
 * The identity of a file's *content* for folder-level comparison. A hash is the
 * real answer; without one, size + extension is the best guess available and the
 * report says so.
 */
const contentKey = (file: AppFile): string => (file.hash ? `h:${file.hash}` : `s:${file.size}:${file.ext}`);

const countBy = (values: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
};

/** How much of `small` is inside `large`, counting duplicates. */
function containment(small: Map<string, number>, large: Map<string, number>): { covered: number; total: number } {
  let covered = 0;
  let total = 0;
  for (const [key, count] of small) {
    total += count;
    covered += Math.min(count, large.get(key) ?? 0);
  }
  return { covered, total };
}

/* ------------------------------------------------------------------ */
/* Pairing                                                             */
/* ------------------------------------------------------------------ */

interface Scored {
  verdict: PairVerdict;
  confidence: number;
  reasons: CompareReason[];
}

/**
 * The judgement for one candidate pair. Lengths are compared in seconds and
 * dimensions in pixels because that is what survives a re-encode.
 */
export function scorePair(left: AppFile, right: AppFile, fuzzy = 80): Scored | null {
  const name = dice(compareStem(left.name), compareStem(right.name));
  const ratio = sizeRatio(left.size, right.size);
  const bothHashed = Boolean(left.hash) && Boolean(right.hash);

  if (bothHashed) {
    if (left.hash === right.hash) {
      return {
        verdict: "exact",
        confidence: 100,
        reasons: [
          { kind: "hash", text: "identical content — the same bytes on both sides" },
        ],
      };
    }

    // Both sides have real content hashes and they disagree. If the names match,
    // this is the case worth shouting about: a sync would overwrite one of them.
    if (name >= 95) {
      return {
        verdict: "conflict",
        confidence: 96,
        reasons: [
          { kind: "name", text: "same name on both sides" },
          { kind: "hash", text: "different content — these are two different files" },
        ],
      };
    }

    const extra: CompareReason[] = [];
    if (ratio === 1) extra.push({ kind: "size", text: "same size to the byte" });
    if (
      left.duration !== undefined &&
      right.duration !== undefined &&
      Math.abs(left.duration - right.duration) <= 2
    ) {
      extra.push({ kind: "duration", text: `lengths within ${Math.round(Math.abs(left.duration - right.duration))} s` });
    }
    if (left.width && left.width === right.width && left.height === right.height) {
      extra.push({ kind: "frame", text: `same frame, ${left.width}×${left.height}` });
    }
    // "Same size" on its own is weak: two unrelated documents can be 4 096 bytes.
    // A shared length or a shared frame is content evidence and stands alone.
    const strong = extra.filter((reason) => reason.kind !== "size");
    if ((name >= fuzzy && extra.length >= 1) || strong.length >= 1) {
      return {
        verdict: "probable",
        confidence: Math.min(90, 62 + extra.length * 8 + (ratio === 1 ? 6 : 0)),
        reasons: [{ kind: "name", text: `names ${name}% alike` }, ...extra],
      };
    }
    return null;
  }

  // Without hashes the strongest honest evidence is: same name, same size.
  if (name >= 98) {
    if (ratio <= 1.001) {
      return {
        verdict: "same-content",
        confidence: 92,
        reasons: [
          { kind: "name", text: "same name on both sides" },
          { kind: "size", text: "exactly the same size — one is a re-save of the other" },
        ],
      };
    }
    if (ratio <= 1.3) {
      return {
        verdict: "probable",
        confidence: 84,
        reasons: [
          { kind: "name", text: "same name on both sides" },
          { kind: "size", text: `sizes ${Math.round((ratio - 1) * 100)}% apart — likely a re-save or edit` },
        ],
      };
    }
    if (ratio > 3) {
      return {
        verdict: "conflict",
        confidence: 90,
        reasons: [
          { kind: "name", text: "same name on both sides" },
          { kind: "size", text: `one is ${Math.round(ratio)}× the size of the other — different files` },
        ],
      };
    }
  }

  const signals: CompareReason[] = [];
  if (name >= fuzzy) signals.push({ kind: "name", text: `names ${name}% alike` });
  if (ratio <= 1.02) signals.push({ kind: "size", text: "same size within 2%" });
  if (
    left.duration !== undefined &&
    right.duration !== undefined &&
    Math.abs(left.duration - right.duration) <= 2
  ) {
    signals.push({ kind: "duration", text: `lengths within ${Math.round(Math.abs(left.duration - right.duration))} s` });
  }
  if (left.width && left.width === right.width && left.height === right.height && name >= 60) {
    signals.push({ kind: "frame", text: `same frame, ${left.width}×${left.height}` });
  }

  // One strong signal (length, frame) is enough; "same size" alone never is.
  const strongSignals = signals.filter((signal) => signal.kind !== "size");
  if (strongSignals.length >= 1 || (signals.length >= 2 && name >= fuzzy) || name >= 96) {
    const confidence = Math.min(92, 60 + signals.length * 9 + Math.round(name / 10));
    return { verdict: "probable", confidence, reasons: signals };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* The report                                                          */
/* ------------------------------------------------------------------ */

/**
 * Compare two folders. Files are paired left-to-right by the strongest evidence
 * available; anything left over is reported as one-sided, and folders are
 * compared by the content they hold rather than by their names.
 */
export function compareFolders(
  leftRoot: string,
  rightRoot: string,
  left: AppFile[],
  right: AppFile[],
  options: CompareOptions = {},
): CompareReport {
  const fuzzy = options.fuzzy ?? 80;
  const minSize = options.minSize ?? 0;
  const usableLeft = left.filter((file) => file.size >= minSize);
  const usableRight = right.filter((file) => file.size >= minSize);

  // Candidates are found by blocking: a file can only pair with one that shares
  // its name, its hash, its size, its length or its frame — never with all of
  // them, which is what makes this linear in practice.
  const byHash = new Map<string, AppFile[]>();
  const byName = new Map<string, AppFile[]>();
  const bySize = new Map<string, AppFile[]>();
  const byFrame = new Map<string, AppFile[]>();
  const byLength = new Map<string, AppFile[]>();

  const remember = (map: Map<string, AppFile[]>, key: string, file: AppFile, limit = 12): void => {
    if (!key) return;
    const list = map.get(key);
    if (!list) map.set(key, [file]);
    else if (list.length < limit) list.push(file);
  };

  for (const file of usableRight) {
    if (file.hash) remember(byHash, file.hash, file);
    remember(byName, compareStem(file.name), file);
    remember(bySize, String(file.size), file);
    if (file.width && file.height) remember(byFrame, `${file.width}x${file.height}`, file);
    if (file.duration !== undefined) remember(byLength, String(Math.round(file.duration)), file);
  }

  const used = new Set<string>();
  const pairs: FilePair[] = [];
  const leftOnly: AppFile[] = [];

  for (const file of usableLeft) {
    const candidates: AppFile[] = [];
    const seen = new Set<string>();
    const push = (list: AppFile[] | undefined) => {
      for (const candidate of list ?? []) {
        if (used.has(candidate.id) || seen.has(candidate.id)) continue;
        seen.add(candidate.id);
        candidates.push(candidate);
      }
    };

    if (file.hash) push(byHash.get(file.hash));
    push(byName.get(compareStem(file.name)));
    push(bySize.get(String(file.size)));
    if (file.width && file.height) push(byFrame.get(`${file.width}x${file.height}`));
    if (file.duration !== undefined) {
      const rounded = Math.round(file.duration);
      push(byLength.get(String(rounded - 1)));
      push(byLength.get(String(rounded)));
      push(byLength.get(String(rounded + 1)));
    }

    let best: { candidate: AppFile; scored: Scored } | null = null;
    for (const candidate of candidates.slice(0, 40)) {
      const scored = scorePair(file, candidate, fuzzy);
      if (!scored) continue;
      if (!best || scored.confidence > best.scored.confidence) best = { candidate, scored };
    }

    if (!best) {
      leftOnly.push(file);
      continue;
    }

    used.add(best.candidate.id);
    const leftFolder = relativeFolder(file.path, leftRoot);
    const rightFolder = relativeFolder(best.candidate.path, rightRoot);
    pairs.push({
      id: `pair-${file.id}`,
      left: file,
      right: best.candidate,
      verdict: best.scored.verdict,
      confidence: best.scored.confidence,
      reasons: best.scored.reasons,
      rearranged: leftFolder !== rightFolder,
      leftFolder,
      rightFolder,
    });
  }

  const rightOnly = usableRight.filter((file) => !used.has(file.id));

  // ---- folders, judged by content -------------------------------------
  const folders = compareFolderContents(leftRoot, usableLeft, rightRoot, usableRight);

  const exact = pairs.filter((pair) => pair.verdict === "exact").length;
  const sameContent = pairs.filter((pair) => pair.verdict === "same-content").length;
  const probable = pairs.filter((pair) => pair.verdict === "probable").length;
  const conflicts = pairs.filter((pair) => pair.verdict === "conflict").length;

  const reclaimableKeepLeft = pairs.reduce((sum, pair) => sum + pair.right.size, 0);
  const reclaimableKeepRight = pairs.reduce((sum, pair) => sum + pair.left.size, 0);

  const hashed = [...usableLeft, ...usableRight].some((file) => Boolean(file.hash));

  const headline = buildHeadline({
    exact,
    sameContent,
    probable,
    conflicts,
    leftOnly: leftOnly.length,
    rightOnly: rightOnly.length,
    mirrors: folders.filter((folder) => folder.verdict === "mirror").length,
    rearranged: folders.filter((folder) => folder.verdict === "rearranged").length,
  });

  return {
    pairs,
    leftOnly,
    rightOnly,
    folders,
    stats: {
      leftFiles: usableLeft.length,
      rightFiles: usableRight.length,
      exact,
      sameContent,
      probable,
      conflicts,
      leftOnly: leftOnly.length,
      rightOnly: rightOnly.length,
      reclaimableKeepLeft,
      reclaimableKeepRight,
      hashed,
    },
    headline,
  };
}

function buildHeadline(counts: {
  exact: number;
  sameContent: number;
  probable: number;
  conflicts: number;
  leftOnly: number;
  rightOnly: number;
  mirrors: number;
  rearranged: number;
}): string {
  const parts: string[] = [];
  const matched = counts.exact + counts.sameContent + counts.probable;
  if (matched === 0 && counts.conflicts === 0 && counts.mirrors === 0 && counts.rearranged === 0) {
    return "Nothing in common — every file here is only on one side.";
  }
  if (matched > 0) parts.push(`${matched} file${matched === 1 ? "" : "s"} on both sides`);
  if (counts.conflicts > 0) {
    parts.push(`${counts.conflicts} name clash${counts.conflicts === 1 ? "" : "es"} holding different files`);
  }
  if (counts.mirrors > 0) parts.push(`${counts.mirrors} folder${counts.mirrors === 1 ? "" : "s"} mirrored exactly`);
  if (counts.rearranged > 0) {
    parts.push(`${counts.rearranged} folder${counts.rearranged === 1 ? "" : "s"} with the same content in a different place`);
  }
  if (counts.leftOnly > 0 || counts.rightOnly > 0) {
    parts.push(`${counts.leftOnly} only on the left, ${counts.rightOnly} only on the right`);
  }
  if (parts.length === 0) return "Nothing in common — every file here is only on one side.";
  const sentence = parts.join(" · ");
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

/**
 * Folder-level judgement. Two folders are the same thing when they hold the same
 * content, not when they share a name — which is exactly how a person would
 * compare two photo libraries.
 */
export function compareFolderContents(
  leftRoot: string,
  left: AppFile[],
  rightRoot: string,
  right: AppFile[],
): FolderMatch[] {
  const group = (files: AppFile[], root: string) => {
    const map = new Map<string, AppFile[]>();
    for (const file of files) {
      const folder = relativeFolder(file.path, root);
      const list = map.get(folder) ?? [];
      list.push(file);
      map.set(folder, list);
    }
    return map;
  };

  const leftFolders = group(left, leftRoot);
  const rightFolders = group(right, rightRoot);
  const matches: FolderMatch[] = [];
  const usedRight = new Set<string>();

  const counts = (files: AppFile[]): Map<string, number> => countBy(files.map(contentKey));

  // 1. Same relative path on both sides — the easy case, still judged by content.
  for (const [folder, files] of leftFolders) {
    const opposite = rightFolders.get(folder);
    if (!opposite) continue;
    usedRight.add(folder);
    const leftCounts = counts(files);
    const rightCounts = counts(opposite);
    const leftInside = containment(leftCounts, rightCounts);
    const rightInside = containment(rightCounts, leftCounts);
    const leftCovered = leftInside.total === 0 ? 1 : leftInside.covered / leftInside.total;
    const rightCovered = rightInside.total === 0 ? 1 : rightInside.covered / rightInside.total;

    let verdict: FolderVerdict;
    let note: string;
    if (leftCovered === 1 && rightCovered === 1 && leftCounts.size === rightCounts.size) {
      verdict = "mirror";
      note = "the same files, folder for folder";
    } else if (leftCovered === 1 && rightCovered < 1) {
      verdict = "subset";
      note = `everything here is also there, plus ${opposite.length - files.length} more`;
    } else if (rightCovered === 1 && leftCovered < 1) {
      verdict = "superset";
      note = `this folder holds everything on the right, plus ${files.length - opposite.length} more`;
    } else {
      verdict = "different";
      note = `${Math.round(Math.min(leftCovered, rightCovered) * 100)}% of the smaller side overlaps`;
    }

    matches.push({
      id: `folder-${folder}`,
      left: folder || ".",
      right: folder || ".",
      verdict,
      leftFiles: files.length,
      rightFiles: opposite.length,
      overlap: Math.min(leftCovered, rightCovered),
      note,
    });
  }

  // 2. Same content, different folder names.
  for (const [folder, files] of leftFolders) {
    if (matches.some((match) => match.left === (folder || "."))) continue;
    const leftCounts = counts(files);
    for (const [otherFolder, otherFiles] of rightFolders) {
      if (usedRight.has(otherFolder)) continue;
      const rightCounts = counts(otherFiles);
      const inside = containment(leftCounts, rightCounts);
      const otherInside = containment(rightCounts, leftCounts);
      if (inside.total === 0) continue;
      const covered = inside.covered / inside.total;
      if (covered < 0.8) continue;

      const verdict: FolderVerdict =
        covered === 1 && otherInside.covered / Math.max(1, otherInside.total) === 1 ? "rearranged" : "subset";
      matches.push({
        id: `folder-${folder}-${otherFolder}`,
        left: folder || ".",
        right: otherFolder || ".",
        verdict,
        leftFiles: files.length,
        rightFiles: otherFiles.length,
        overlap: covered,
        note:
          verdict === "rearranged"
            ? "the same content, sitting under a different name"
            : `${Math.round(covered * 100)}% of this folder is in ${otherFolder || "."}`,
      });
      usedRight.add(otherFolder);
      break;
    }
  }

  // 3. Folders only on one side are worth naming: they are the "plus more".
  for (const [folder, files] of rightFolders) {
    if (usedRight.has(folder)) continue;
    if (matches.some((match) => match.right === (folder || "."))) continue;
    matches.push({
      id: `folder-right-${folder}`,
      left: "—",
      right: folder || ".",
      verdict: "different",
      leftFiles: 0,
      rightFiles: files.length,
      overlap: 0,
      note: "only on the right",
    });
  }
  for (const [folder, files] of leftFolders) {
    if (matches.some((match) => match.left === (folder || "."))) continue;
    matches.push({
      id: `folder-left-${folder}`,
      left: folder || ".",
      right: "—",
      verdict: "different",
      leftFiles: files.length,
      rightFiles: 0,
      overlap: 0,
      note: "only on the left",
    });
  }

  // Mirrors first, then content matches, then the rest.
  const rank: Record<FolderVerdict, number> = { mirror: 0, rearranged: 1, superset: 2, subset: 3, different: 4 };
  return matches.sort((a, b) => rank[a.verdict] - rank[b.verdict] || b.overlap - a.overlap);
}

/* ------------------------------------------------------------------ */
/* The plan                                                            */
/* ------------------------------------------------------------------ */

export type CompareSide = "left" | "right";

export interface ComparePlan {
  side: CompareSide;
  /** The files that would be recycled — always from the side that does not win. */
  removals: AppFile[];
  /** Files kept on the winning side. */
  kept: AppFile[];
  bytes: number;
  /** Conflicts are never removed automatically; the user has to look at them. */
  skippedConflicts: number;
}

/**
 * "Keep left" / "Keep right" as one plan. Conflicting pairs are always left
 * alone: two different files that happen to share a name are a decision for a
 * person, not for a button.
 */
export function comparePlan(report: CompareReport, side: CompareSide): ComparePlan {
  const winning = report.pairs.filter((pair) => pair.verdict !== "conflict");
  const removals = winning.map((pair) => (side === "left" ? pair.right : pair.left));
  const kept = winning.map((pair) => (side === "left" ? pair.left : pair.right));
  const bytes = removals.reduce((sum, file) => sum + file.size, 0);
  return {
    side,
    removals,
    kept,
    bytes,
    skippedConflicts: report.pairs.filter((pair) => pair.verdict === "conflict").length,
  };
}

/** Verdict label, tooltip and tone in one place so the UI cannot drift. */
export const VERDICT_META: Record<PairVerdict, { label: string; tone: "ok" | "accent" | "warn" | "danger"; hint: string }> = {
  exact: { label: "identical", tone: "ok", hint: "The same bytes on both sides." },
  "same-content": {
    label: "same content",
    tone: "accent",
    hint: "Same name and size, different bytes — one was re-saved.",
  },
  probable: { label: "probable copy", tone: "warn", hint: "Strong evidence, not proof. The reasons are listed." },
  conflict: {
    label: "name clash",
    tone: "danger",
    hint: "Same name, different files. Do not overwrite either one without looking.",
  },
};

export const FOLDER_VERDICT_META: Record<FolderVerdict, { label: string; tone: "ok" | "accent" | "warn" | "neutral" }> = {
  mirror: { label: "mirror", tone: "ok" },
  rearranged: { label: "same content, moved", tone: "accent" },
  superset: { label: "holds more", tone: "accent" },
  subset: { label: "holds less", tone: "warn" },
  different: { label: "different", tone: "neutral" },
};
