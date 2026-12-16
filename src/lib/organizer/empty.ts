/**
 * Empty folders — which ones are structure, and which are just a husk.
 *
 * A folder with nothing in it is not automatically junk. Three of them are:
 *
 *   structure   `Projects/` holding `Projects/Acme/file.txt` — it is a parent,
 *               even though it holds no file of its own. Never suggested.
 *   scaffold    `src`, `assets`, `docs`, `tests` — a project a person has just
 *               started, or keeps ready. Never suggested (unless the user says
 *               otherwise through the ignore list).
 *   kept        the user pressed "Keep" once. Never suggested again.
 *   junk        a leaf with no files, no non-empty children, no reason. The
 *               only class that gets a suggestion, and even then it is a
 *               suggestion — the removal is a plan the user confirms.
 *
 * Pure: takes the folder tree the scan already built. No filesystem work, no
 * deletion, no clock.
 */

import type { FolderTree } from "./tree";

export type EmptyKind = "structural" | "scaffold" | "kept" | "junk";

export interface EmptyFolder {
  /** Path relative to the root, forward slashes. */
  rel: string;
  name: string;
  kind: EmptyKind;
  reason: string;
  depth: number;
}

export interface EmptyReport {
  /** Every folder that holds no files at any depth. */
  all: EmptyFolder[];
  /** The ones worth reviewing. */
  junk: EmptyFolder[];
  structural: EmptyFolder[];
  scaffold: EmptyFolder[];
  kept: EmptyFolder[];
  /** True when nothing on disk needs a decision. */
  clean: boolean;
}

export interface EmptyOptions {
  /** Relative paths the user asked to keep (case-insensitive, path or name). */
  keep?: string[];
  /** Name patterns that always mean structure. */
  scaffoldNames?: string[];
  /** Anything this returns true for is skipped entirely (protection, system). */
  skip?: (rel: string) => boolean;
}

const normalize = (value: string) => value.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").toLowerCase();

const basename = (rel: string) => rel.split("/").pop() ?? rel;

const matchesAny = (rel: string, list: string[]): boolean => {
  const target = normalize(rel);
  const name = normalize(basename(rel));
  return list.some((entry) => {
    const clean = normalize(entry);
    if (!clean) return false;
    return target === clean || name === clean || target.startsWith(`${clean}/`) && !clean.includes("/");
  });
};

/**
 * Recursively-empty folders, classified.
 *
 * A folder is empty when no file sits inside it *or inside anything below it*.
 * Folders that hold no direct files but do hold a non-empty child are structural
 * ancestors — reported, never suggested.
 */
export function classifyEmptyFolders(tree: FolderTree, options: EmptyOptions = {}): EmptyReport {
  const keep = options.keep ?? [];
  const scaffoldNames = new Set((options.scaffoldNames ?? []).map(normalize));

  // Files per folder, and per subtree.
  const direct = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const node of tree.nodes.values()) {
    direct.set(normalize(node.rel), node.files);
    if (node.parent) {
      const list = children.get(normalize(node.parent)) ?? [];
      list.push(normalize(node.rel));
      children.set(normalize(node.parent), list);
    }
  }

  const holds = new Map<string, boolean>(); // does the subtree hold a file at all
  const visit = (rel: string): boolean => {
    const known = holds.get(rel);
    if (known !== undefined) return known;
    let any = (direct.get(rel) ?? 0) > 0;
    for (const child of children.get(rel) ?? []) {
      if (visit(child)) any = true;
    }
    holds.set(rel, any);
    return any;
  };

  const all: EmptyFolder[] = [];
  const structural: EmptyFolder[] = [];
  const scaffold: EmptyFolder[] = [];
  const kept: EmptyFolder[] = [];
  const junk: EmptyFolder[] = [];

  const nodes = [...tree.nodes.values()].sort((a, b) => a.depth - b.depth || a.rel.localeCompare(b.rel));

  for (const node of nodes) {
    const rel = normalize(node.rel);
    if (options.skip?.(node.rel)) continue;
    if (visit(rel)) continue; // something below it has files → not empty at all

    const depth = node.depth;
    const hasChildren = (children.get(rel) ?? []).length > 0;

    let kind: EmptyKind;
    let reason: string;
    if (hasChildren) {
      kind = "structural";
      reason = "it is a parent of other folders";
    } else if (matchesAny(node.rel, keep)) {
      kind = "kept";
      reason = "you asked to keep it";
    } else if (scaffoldNames.has(normalize(node.name))) {
      kind = "scaffold";
      reason = `“${node.name}” is a scaffold folder — a new project starts with it`;
    } else if (matchesAny(node.rel, options.scaffoldNames ?? [])) {
      kind = "scaffold";
      reason = `“${node.name}” looks like structure, not junk`;
    } else {
      kind = "junk";
      reason =
        node.files === 0 && depth > 1
          ? "empty, and nothing else needs it"
          : "empty, and nothing else needs it";
    }

    const entry: EmptyFolder = { rel: node.rel, name: node.name, kind, reason, depth };
    all.push(entry);
    if (kind === "structural") structural.push(entry);
    else if (kind === "scaffold") scaffold.push(entry);
    else if (kind === "kept") kept.push(entry);
    else junk.push(entry);
  }

  // "Kept" also covers the user silencing a specific path later on.
  return {
    all,
    junk: junk.sort((a, b) => b.depth - a.depth || a.rel.localeCompare(b.rel)),
    structural,
    scaffold,
    kept,
    clean: junk.length === 0,
  };
}

/** One sentence for the Insights card. */
export function summarizeEmpties(report: EmptyReport): string {
  if (report.junk.length === 0) return "No empty folders to review.";
  return `${report.junk.length} empty folder${report.junk.length === 1 ? "" : "s"} that nothing needs.`;
}
