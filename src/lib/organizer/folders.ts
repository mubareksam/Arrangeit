/**
 * Organising the folders themselves.
 *
 * Arranging files fixes what is *in* a folder; it leaves the folder itself where
 * it was. A Downloads folder that has accumulated `2024 Photos`, `Old renders`,
 * `Website assets` and `Client work` is still a flat pile of folders — the same
 * crowd, one level up.
 *
 * This module plans *directory* moves, with the same rules the file planner uses:
 *
 *  - it only ever considers the folders at the top of the arranged folder, and
 *    never one that the file plan is about to write into;
 *  - it reads what a folder contains (dominant category, dominant year) and what
 *    it is called;
 *  - it refuses to build a pointless layer: a folder only moves into a category
 *    when a category folder already exists or when at least two folders would
 *    join the same one;
 *  - protected folders (`.git`, `node_modules`, Windows…) are never touched.
 *
 * Pure: the UI shows exactly the moves that will run.
 */

import { CATEGORY_BY_ID, categoryFolder, categoryOfFolderName, classify, type CategoryId } from "./taxonomy";
import { isProtectedDirName, protectedSegment, protectionOf } from "./protected";
import { relFolder, type FolderTree } from "./tree";
import { isoDate } from "./structures";
import type { AppFile } from "./types";

/** Off, group by what the folder holds, or group by the year it holds. */
export type FolderStrategy = "off" | "content" | "year";

export interface FolderCandidate {
  /** Path relative to the root, e.g. `2024 Photos`. */
  rel: string;
  name: string;
  files: number;
  bytes: number;
  /** Dominant category, null when the contents are genuinely mixed. */
  category: CategoryId | null;
  /** Dominant year, null when it spans years or holds no dated file. */
  year: number | null;
  /** True when this folder (or a parent of it) receives files from the plan. */
  destination: boolean;
}

export interface FolderMove {
  from: string;
  /** New parent, relative to the root (`""` = top level, `Images` = inside it). */
  to: string;
  /** Full destination path, e.g. `Images/2024 Photos`. */
  target: string;
  files: number;
  bytes: number;
  reason: string;
  status: "ok" | "skip";
  skip?: string;
}

/** The first path segment — the folder as it appears at the top of the root. */
export function topSegment(rel: string): string {
  return rel.split("/")[0] ?? "";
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

/**
 * Reads every top-level folder: how much it holds, what it mostly is, and which
 * year it mostly belongs to.
 */
export function folderCandidates(
  files: AppFile[],
  root: string,
  tree: FolderTree,
  destinations: Set<string>,
): FolderCandidate[] {
  const buckets = new Map<string, { files: number; bytes: number; categories: Map<CategoryId, number>; years: Map<number, number>; dated: number }>();

  for (const file of files) {
    const rel = relFolder(file.path, root);
    const top = topSegment(rel);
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

  // Empty folders from the scan: they can be candidates too, they just have no
  // contents to judge by.
  for (const node of tree.nodes.values()) {
    if (node.depth !== 1) continue;
    if (isProtectedDirName(node.name) || protectedSegment(node.rel)) continue;
    if (!buckets.has(node.name)) {
      buckets.set(node.name, { files: 0, bytes: 0, categories: new Map(), years: new Map(), dated: 0 });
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
      destination: [...destinations].some((target) => target.toLowerCase() === name.toLowerCase()),
    }))
    .sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));
}

export interface FolderPlanOptions {
  strategy: FolderStrategy;
  /** Top-level folders the file plan writes into — never moved. */
  destinations: Set<string>;
  /** Folder names that already exist at the top of the root. */
  existing: Set<string>;
}

/**
 * Plans the folder moves. Every candidate appears in the result — the ones that
 * stay put carry `status: "skip"` and the reason, so the panel can explain
 * itself instead of silently doing nothing.
 */
export function planFolderMoves(
  files: AppFile[],
  root: string,
  tree: FolderTree,
  options: FolderPlanOptions,
): FolderMove[] {
  if (options.strategy === "off") return [];

  const candidates = folderCandidates(files, root, tree, options.destinations);
  const moves: FolderMove[] = [];

  // A container that already exists wins even when it is named differently:
  // photos belong in `Camera Roll` if that is what the images folder is called,
  // not in a fresh `Images` beside it.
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

  // Decide the group each folder would join, then only keep groups that are
  // worth a layer: an existing container, or two or more folders.
  const proposed = candidates.map((candidate) => {
    const skip = (reason: string): FolderMove => ({
      from: candidate.rel,
      to: "",
      target: candidate.rel,
      files: candidate.files,
      bytes: candidate.bytes,
      reason: "stays put",
      status: "skip",
      skip: reason,
    });

    if (candidate.destination) return skip("receives files from this plan");
    if (candidate.files === 0) return skip("empty");
    const protectedFile = protectionOf({ name: candidate.name, ext: "" }, candidate.rel);
    if (protectedFile) return skip(protectedFile.reason);

    const ownCategory = categoryOfFolderName(candidate.name);
    if (ownCategory) {
      // `Images`, `Documents`… are containers already; a container inside itself
      // is exactly the kind of nesting this feature exists to prevent.
      return skip(`already a ${CATEGORY_BY_ID[ownCategory].noun} folder`);
    }

    if (options.strategy === "content") {
      if (!candidate.category) return skip("too mixed to name");
      if (candidate.category === "other") return skip("no recognisable contents");
      const parent = containerByCategory.get(candidate.category) ?? categoryFolder(candidate.category);
      return {
        from: candidate.rel,
        to: parent,
        target: `${parent}/${candidate.name}`,
        files: candidate.files,
        bytes: candidate.bytes,
        reason: `mostly ${CATEGORY_BY_ID[candidate.category].noun} files`,
        status: "ok" as const,
      };
    }

    // year
    const yearInName = /(19|20)\d{2}/.exec(candidate.name)?.[0];
    const year = candidate.year ?? (yearInName ? Number(yearInName) : null);
    if (!year) return skip("no clear year");
    if (candidate.name === String(year)) return skip("already a year folder");
    return {
      from: candidate.rel,
      to: String(year),
      target: `${year}/${candidate.name}`,
      files: candidate.files,
      bytes: candidate.bytes,
      reason: `contents are from ${year}`,
      status: "ok" as const,
    };
  });

  const groups = new Map<string, FolderMove[]>();
  for (const move of proposed) {
    if (move.status !== "ok") continue;
    const list = groups.get(move.to) ?? [];
    list.push(move);
    groups.set(move.to, list);
  }

  for (const move of proposed) {
    if (move.status !== "ok") {
      moves.push(move);
      continue;
    }
    const group = groups.get(move.to) ?? [];
    const containerExists =
      options.existing.has(move.to.toLowerCase()) ||
      [...containerByCategory.values()].some((name) => name.toLowerCase() === move.to.toLowerCase());
    if (group.length < 2 && !containerExists) {
      moves.push({
        ...move,
        status: "skip",
        skip: `alone in “${move.to}” — a layer for one folder is clutter`,
        target: move.from,
      });
      continue;
    }
    // Never move a folder into something that is inside it, or onto itself.
    if (move.to === move.from || move.to.startsWith(`${move.from}/`)) {
      moves.push({ ...move, status: "skip", skip: "already there", target: move.from });
      continue;
    }
    if (options.existing.has(move.target.toLowerCase())) {
      moves.push({ ...move, status: "skip", skip: "a folder with that name is already there", target: move.from });
      continue;
    }
    moves.push(move);
  }

  return moves.sort((a, b) => Number(b.status === "ok") - Number(a.status === "ok") || b.files - a.files);
}

/** The moves that will actually run. */
export function runnableFolderMoves(moves: FolderMove[]): FolderMove[] {
  return moves.filter((move) => move.status === "ok");
}
