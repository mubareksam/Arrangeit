/**
 * The folders that already exist, and what the plan does about them.
 *
 * The old behaviour was the obvious one and the wrong one: work out a folder for
 * every file, create it, move. Run it twice and `Code` becomes `Code`, `03_Code`,
 * `Code (2)` — three folders, one idea, and a mess that grows every time you
 * press the button.
 *
 * So the plan is now *reconciled* with the disk before anything moves:
 *
 *   1. every folder the plan wants is matched against the tree that is already
 *      there — by name, ignoring `01_` prefixes, plural forms and synonyms, and
 *      by meaning (`Codes`, `src`, `Source` all mean code);
 *   2. an existing folder wins: the files go into it, prefix and all;
 *   3. duplicate folders that mean the same thing in the same place are found,
 *      one is kept and the rest are marked as sources — their files move into the
 *      keeper and the leftovers are pruned afterwards.
 *
 * Nothing here touches disk; it is all pure, so the preview can show exactly
 * what will happen.
 */

import { CATEGORY_BY_ID, categoryOfFolderName, normalizeFolderName, type CategoryId } from "./taxonomy";
import { isProtectedDirName, protectedSegment } from "./protected";

export interface FolderNode {
  /** Path relative to the arranged root: `"Code"`, `"Design/Assets"`. */
  rel: string;
  name: string;
  /** Parent rel, `""` for a top-level folder. */
  parent: string;
  depth: number;
  category: CategoryId | null;
  files: number;
  bytes: number;
}

export interface FolderTree {
  root: string;
  /** rel (lowercased) → node */
  nodes: Map<string, FolderNode>;
  byCategory: Map<CategoryId, FolderNode[]>;
  topLevel: FolderNode[];
  /** Directories the system or a tool owns — never offered as a destination. */
  protectedDirs: string[];
}

const key = (rel: string) => rel.replace(/\\/g, "/").toLowerCase();

/** The first segment of a folder path: `Design/Assets` → `Design`. */
export function topSegmentOf(rel: string): string {
  return rel.split("/")[0] ?? "";
}

/** `C:\Users\sam\Downloads\Code\old\a.ts` → `Code/old` */
export function relFolder(filePath: string, root: string): string {
  const normalizedRoot = root.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalizedPath = filePath.replace(/\\/g, "/");
  if (!normalizedRoot || !normalizedPath.toLowerCase().startsWith(normalizedRoot.toLowerCase())) return "";
  const rest = normalizedPath.slice(normalizedRoot.length).replace(/^\/+/, "");
  const parts = rest.split("/");
  parts.pop(); // the file name
  return parts.join("/");
}

function nodeFor(tree: FolderTree, rel: string): FolderNode | null {
  return tree.nodes.get(key(rel)) ?? null;
}

/**
 * Builds the index from what the scan found (and, when the scanner reported
 * them, empty directories too — those are merge candidates that hold no files).
 */
export function buildTree(files: { path: string; size: number }[], root: string, dirs: string[] = []): FolderTree {
  const tree: FolderTree = {
    root,
    nodes: new Map(),
    byCategory: new Map(),
    topLevel: [],
    protectedDirs: [],
  };

  const ensure = (rel: string): FolderNode | null => {
    const clean = rel.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!clean) return null;
    const existing = tree.nodes.get(key(clean));
    if (existing) return existing;
    const parts = clean.split("/");
    const parent = parts.slice(0, -1).join("/");
    if (parent) ensure(parent);
    const name = parts[parts.length - 1];
    const node: FolderNode = {
      rel: clean,
      name,
      parent,
      depth: parts.length,
      category: categoryOfFolderName(name),
      files: 0,
      bytes: 0,
    };
    tree.nodes.set(key(clean), node);
    if (node.depth === 1) tree.topLevel.push(node);
    if (node.category) {
      const list = tree.byCategory.get(node.category) ?? [];
      list.push(node);
      tree.byCategory.set(node.category, list);
    }
    return node;
  };

  for (const dir of dirs) {
    // The scanner reports relative paths; a caller may hand us absolute ones.
    const normalized = dir.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const absolute = /^[a-z]:\//i.test(normalized) || normalized.startsWith("/");
    const rel = absolute ? relFolder(`${normalized}/.keep`, root) : normalized;
    if (!rel) continue;
    if (protectedSegment(rel)) {
      tree.protectedDirs.push(rel);
      continue;
    }
    ensure(rel);
  }

  for (const file of files) {
    const rel = relFolder(file.path, root);
    const node = ensure(rel);
    if (!node) continue; // a root-level file
    node.files += 1;
    node.bytes += file.size;
  }

  for (const list of tree.byCategory.values()) list.sort((a, b) => a.depth - b.depth || b.files - a.files);
  tree.topLevel.sort((a, b) => b.files - a.files || a.name.localeCompare(b.name));
  return tree;
}

/* ------------------------------------------------------------------ */
/* Reconciling a plan with the disk                                    */
/* ------------------------------------------------------------------ */

export interface ReuseNote {
  /** Folder the plan wanted. */
  from: string;
  /** Folder that already exists and will be used instead. */
  to: string;
  files: number;
  /** "same name", "same meaning (code)" — why they are the same folder. */
  reason: string;
}

export interface MergeNote {
  category: CategoryId;
  label: string;
  /** The folder that survives. */
  keeper: string;
  /** Folders that become empty once their files move into the keeper. */
  sources: { rel: string; files: number }[];
  /** Files inside the sources that this plan will move. */
  moving: number;
}

export interface ReconcileOptions {
  /** Write into folders that already exist instead of creating twins. */
  reuse: boolean;
  /** Consolidate folders that mean the same thing. */
  merge: boolean;
  /** How deep to look for a category folder when nothing matches at that level. */
  maxDepth?: number;
  /**
   * v2.5 — the user protected this folder. A protected folder is never reused
   * as a destination and never consolidated: writing into it would put files
   * where the user asked us not to go.
   */
  isProtected?: (rel: string) => boolean;
  /** v2.5 — may a plan write into a folder the user protected? Default no. */
  writeIntoProtected?: boolean;
}

export interface ReconcileResult {
  /** planned folder → folder that will really be used */
  map: Map<string, string>;
  reuse: ReuseNote[];
  merges: MergeNote[];
  /** Folders that do not exist yet. */
  created: string[];
  /** Remap a planned folder path. Always safe to call. */
  folder: (planned: string) => string;
  /** Source folders to delete after the move, deepest first. */
  prunable: string[];
}

function categoryLabel(category: CategoryId): string {
  return CATEGORY_BY_ID[category].folder.toLowerCase();
}

/** Sibling candidates, i.e. the folders that share a parent with `parent`. */
function siblings(tree: FolderTree, parent: string): FolderNode[] {
  const wanted = key(parent);
  return [...tree.nodes.values()].filter((node) => key(node.parent) === wanted);
}

function matchSibling(tree: FolderTree, parent: string, segment: string): { node: FolderNode; reason: string } | null {
  const nodes = siblings(tree, parent);
  if (nodes.length === 0) return null;

  const wanted = normalizeFolderName(segment);
  const exact = nodes.find((node) => normalizeFolderName(node.name) === wanted);
  if (exact) return { node: exact, reason: "same name" };

  const category = categoryOfFolderName(segment);
  if (!category) return null;
  const byMeaning = nodes.filter((node) => node.category === category);
  if (byMeaning.length === 0) return null;
  // Prefer the one that already holds the most, then the shallowest name.
  byMeaning.sort((a, b) => b.files - a.files || a.name.length - b.name.length);
  return { node: byMeaning[0], reason: `same meaning (${categoryLabel(category)})` };
}

/** A unique category folder somewhere near the top of the tree. */
function matchAnywhere(tree: FolderTree, segment: string, maxDepth: number): { node: FolderNode; reason: string } | null {
  const category = categoryOfFolderName(segment);
  if (!category) return null;
  const candidates = (tree.byCategory.get(category) ?? []).filter((node) => node.depth <= maxDepth);
  if (candidates.length !== 1) return null;
  const [node] = candidates;
  return { node, reason: `existing “${node.name}” folder` };
}

/**
 * Maps every folder the plan wants onto the tree, reusing and merging as asked.
 * Planned paths are resolved segment by segment, so `2024/Images` can land in
 * `2024/Photo`, while a plain `Images` can land in a top-level `Pictures`.
 */
export function reconcileFolders(planned: string[], tree: FolderTree, options: ReconcileOptions): ReconcileResult {
  const map = new Map<string, string>();
  const reuse: ReuseNote[] = [];
  const merges: MergeNote[] = [];
  const created: string[] = [];
  const maxDepth = options.maxDepth ?? 2;

  const resolve = (plannedPath: string): string => {
    const clean = plannedPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    if (!clean) return clean;
    if (map.has(clean)) return map.get(clean)!;

    const segments = clean.split("/");
    let parent = "";
    const resolved: string[] = [];

    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index];
      let chosen: { rel: string; reason: string } | null = null;

      const blocked = (rel: string) => Boolean(options.isProtected?.(rel)) && !options.writeIntoProtected;

      if (options.reuse) {
        const sibling = matchSibling(tree, parent, segment);
        if (sibling && !blocked(sibling.node.rel)) chosen = { rel: sibling.node.rel, reason: sibling.reason };
        else if (parent === "") {
          // Nothing at the top level with that name — but there may be exactly one
          // folder *somewhere* that means this. Use it rather than make a twin.
          const anywhere = matchAnywhere(tree, segment, maxDepth);
          if (anywhere && !blocked(anywhere.node.rel)) chosen = { rel: anywhere.node.rel, reason: anywhere.reason };
        }
      }

      if (chosen) {
        const wouldHaveBeen = [...resolved, segment].join("/");
        if (key(chosen.rel) !== key(wouldHaveBeen) || chosen.reason !== "same name") {
          // A different name (prefix, plural, synonym) is worth reporting; the
          // same name still is, because it means "your folder, not a new one".
          reuse.push({ from: clean, to: chosen.rel, files: 0, reason: chosen.reason });
        } else {
          reuse.push({ from: clean, to: chosen.rel, files: 0, reason: "same name" });
        }
        resolved.push(...chosen.rel.split("/").slice(resolved.length));
      } else {
        resolved.push(segment);
      }
      parent = resolved.join("/");
    }

    const finalPath = resolved.join("/");
    map.set(clean, finalPath);
    return finalPath;
  };

  for (const folder of planned) {
    const finalPath = resolve(folder);
    if (!tree.nodes.has(key(finalPath)) && !created.includes(finalPath)) created.push(finalPath);
  }

  /* ---- consolidate duplicates that mean the same thing -------------- */

  if (options.merge) {
    const usedCategories = new Map<CategoryId, Set<string>>(); // category → parents touched
    for (const finalPath of new Set(map.values())) {
      const parts = finalPath.split("/");
      const name = parts[parts.length - 1];
      const parent = parts.slice(0, -1).join("/");
      const category = categoryOfFolderName(name);
      if (!category) continue;
      const parents = usedCategories.get(category) ?? new Set<string>();
      parents.add(key(parent));
      usedCategories.set(category, parents);
    }

    for (const [category, parents] of usedCategories) {
      for (const parentKey of parents) {
        const parent = [...tree.nodes.values()].find((node) => key(node.rel) === parentKey)?.rel ?? "";
        const nodes = (tree.byCategory.get(category) ?? []).filter((node) => key(node.parent) === parentKey);
        if (nodes.length < 2) continue;

        const plannedKeeper = [...map.values()].find(
          (finalPath) =>
            key(finalPath.split("/").slice(0, -1).join("/")) === parentKey &&
            categoryOfFolderName(finalPath.split("/").pop() ?? "") === category,
        );
        const keeper =
          nodes.find((node) => plannedKeeper && key(node.rel) === key(plannedKeeper)) ??
          [...nodes].sort((a, b) => b.files - a.files || a.name.length - b.name.length)[0];
        const sources = nodes.filter((node) => node !== keeper && !options.isProtected?.(node.rel));
        if (options.isProtected?.(keeper.rel)) continue; // never pour folders into a protected one
        if (sources.length === 0) continue;

        // Every planned folder that meant this category now points at the keeper.
        for (const [from, to] of [...map.entries()]) {
          const parts = to.split("/");
          if (key(parts.slice(0, -1).join("/")) !== parentKey) continue;
          if (categoryOfFolderName(parts[parts.length - 1]) !== category) continue;
          map.set(from, keeper.rel);
        }

        merges.push({
          category,
          label: CATEGORY_BY_ID[category].folder,
          keeper: keeper.rel,
          sources: sources.map((node) => ({ rel: node.rel, files: node.files })),
          moving: sources.reduce((sum, node) => sum + node.files, 0),
        });
        void parent;
      }
    }
  }

  /* ---- what is left to delete --------------------------------------- */

  const keeps = new Set([...map.values()].map(key));
  const prunable = merges
    .flatMap((merge) => merge.sources.map((source) => source.rel))
    .filter((rel) => !keeps.has(key(rel)))
    .sort((a, b) => b.split("/").length - a.split("/").length || b.length - a.length);

  const result: ReconcileResult = {
    map,
    reuse,
    merges,
    created,
    folder: (plannedPath: string) => {
      const clean = plannedPath.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      return map.get(clean) ?? clean;
    },
    prunable,
  };

  // One note per (from, to) pair, however many segments produced it.
  const seenNotes = new Set<string>();
  result.reuse = reuse.filter((note) => {
    const id = `${key(note.from)}→${key(note.to)}`;
    if (seenNotes.has(id)) return false;
    seenNotes.add(id);
    return true;
  });
  // A folder that only exists in the plan is "created", never "reused".
  result.created = created.filter((rel) => !tree.nodes.has(key(rel)));
  return result;
}

/**
 * Which existing folders look like a crowded duplicate of another — the same
 * check the planner uses, exposed so the UI can explain the situation even
 * before an arrange is run.
 */
export function duplicateFolders(tree: FolderTree): { category: CategoryId; nodes: FolderNode[] }[] {
  const groups: { category: CategoryId; nodes: FolderNode[] }[] = [];
  for (const [category, nodes] of tree.byCategory) {
    const byParent = new Map<string, FolderNode[]>();
    for (const node of nodes) {
      const list = byParent.get(key(node.parent)) ?? [];
      list.push(node);
      byParent.set(key(node.parent), list);
    }
    for (const list of byParent.values()) {
      if (list.length > 1) groups.push({ category, nodes: list });
    }
  }
  return groups.sort((a, b) => b.nodes.length - a.nodes.length);
}

/** Folders in the tree nobody should be offered as a target. */
export function destinationFolders(tree: FolderTree): FolderNode[] {
  return [...tree.nodes.values()]
    .filter((node) => !isProtectedDirName(node.name) && !protectedSegment(node.rel))
    .sort((a, b) => a.depth - b.depth || b.files - a.files);
}

export { nodeFor };


export interface ChildFolder {
  name: string;
  path: string;
  /** Files directly inside, or null when the scan did not read them. */
  files: number | null;
  bytes: number;
  /** Folders nested below this one. */
  subfolders: number;
}

/**
 * The folders a person sees when they open the arranged folder: what the disk
 * listing found, plus anything the plan has already moved files into (so a
 * freshly created bucket is visible before the next listing lands).
 *
 * This is the fix for "everything disappeared": the panel used to render files
 * only, so once everything sat inside buckets the folder looked empty.
 */
export function childFolders(
  listed: { name: string; path: string; files: number; bytes: number }[],
  tree: FolderTree,
  root: string,
): ChildFolder[] {
  const nested = new Map<string, number>();
  for (const node of tree.nodes.values()) {
    if (node.depth !== 2) continue;
    const top = node.parent.toLowerCase();
    nested.set(top, (nested.get(top) ?? 0) + 1);
  }

  const out = new Map<string, ChildFolder>();
  for (const entry of listed) {
    out.set(entry.path.toLowerCase(), {
      name: entry.name,
      path: entry.path,
      files: entry.files,
      bytes: entry.bytes,
      subfolders: nested.get(entry.name.toLowerCase()) ?? 0,
    });
  }

  const base = root.replace(/[\\/]+$/, "");
  for (const node of tree.topLevel) {
    const path = `${base}\\${node.rel.split("/").join("\\")}`;
    if (out.has(path.toLowerCase())) continue;
    out.set(path.toLowerCase(), {
      name: node.name,
      path,
      files: node.files,
      bytes: node.bytes,
      subfolders: nested.get(node.rel.toLowerCase()) ?? 0,
    });
  }

  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** One level up: `C:\\a\\b` → `C:\\a`, a drive root or a bare name → "". */
export function parentOf(path: string): string {
  const trimmed = (path || "").replace(/[\\/]+$/, "");
  if (!trimmed) return "";
  const separator = trimmed.includes("\\") ? "\\" : "/";
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 1) return "";
  const joined = parts.slice(0, -1).join(separator);
  // `/home/sam` keeps its leading slash; `C:\Users` joins to `C:`.
  return /^[\\/]/.test(trimmed) ? `${separator}${joined}` : joined;
}
