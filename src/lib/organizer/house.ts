/**
 * The house — collapsing a flat pile of folders into one small, navigable tree.
 *
 * Grouping related folders (`folders.ts`) answers "these three are about sound,
 * put them together". It does not answer the complaint that made people stop
 * using it: `Downloads` with **128 folders** in it. Grouping moves two or three
 * of them, needs the rest to already relate to something, and the pile stays a
 * pile.
 *
 * So this planner starts from the other end. One folder is the trunk, and
 * *every* folder at the top of the root goes into it:
 *
 *   Downloads/
 *     Organised/                     ← the only folder left at the top
 *       Media/                       ← areas: six, never more
 *         Footage/                   ← leaves, only when folders share one
 *           Camera Roll/
 *           Screen recordings/
 *         Sound Effects/
 *           sfx typo/
 *           sfx fx/
 *       Documents/
 *         Business/
 *           invoices-2024/
 *       Projects/
 *         site-rebuild/
 *       Software/
 *         Installers/
 *       Other/
 *         old stuff/
 *
 * The rules:
 *
 *  - every top-level folder is accounted for: it either moves into the tree or
 *    carries the reason it stays (protected, already an area, name clash);
 *  - the number of areas never depends on how many folders there were — six is
 *    the whole vocabulary, and empty areas are not created;
 *  - a leaf layer only exists when two or more folders share it, when the folder
 *    *is* the leaf's name, or when that leaf folder is already on disk. One
 *    folder per layer is a click for nothing;
 *  - a folder is never moved into itself, into its own child, or onto a name
 *    that is already taken at the destination;
 *  - running it twice is safe: the second run tidies the house it finds instead
 *    of building a second one.
 *
 * Pure: the panel shows exactly the moves that will run.
 */

import { CATEGORY_BY_ID, categoryFolder, categoryOfFolderName, classify, normalizeFolderName, type CategoryId } from "./taxonomy";
import { isProtectedDirName, protectedSegment } from "./protected";
import { purposeOfFolderName } from "./folders";
import { relFolder, type FolderNode, type FolderTree } from "./tree";
import type { AppFile } from "./types";

/** The name of the trunk. Reused when a folder with this name already exists. */
export const HOUSE_NAME = "Organised";

/** Areas, in the order they are offered. Six is the whole vocabulary. */
export interface HouseAreaDef {
  id: string;
  name: string;
  /** What belongs here, in a few words. */
  blurb: string;
  categories: CategoryId[];
}

export const HOUSE_AREAS: HouseAreaDef[] = [
  { id: "media", name: "Media", blurb: "footage, photos, sound", categories: ["images", "videos", "audio"] },
  { id: "design", name: "Design", blurb: "graphics, models, fonts", categories: ["design", "models", "fonts"] },
  { id: "documents", name: "Documents", blurb: "papers, sheets, slides", categories: ["documents", "data"] },
  { id: "projects", name: "Projects", blurb: "code and working files", categories: ["code"] },
  { id: "software", name: "Software", blurb: "installers and archives", categories: ["installers", "archives"] },
  { id: "other", name: "Other", blurb: "nothing recognisable", categories: ["other"] },
];

const AREA_BY_ID = new Map(HOUSE_AREAS.map((area) => [area.id, area]));

/** Purposes from `folders.ts` → the area they belong to. The purpose names the leaf. */
const PURPOSE_AREA: Record<string, string> = {
  "Sound Effects": "media",
  Music: "media",
  Voice: "media",
  Renders: "media",
  Footage: "media",
  Textures: "design",
  References: "design",
  Brand: "design",
  UI: "design",
  Assets: "design",
  Documentation: "documents",
  Business: "documents",
  Projects: "projects",
};

/**
 * A leaf may not share its area's name (`Documents/Documents`). Where the
 * category folder would collide, the leaf takes the word a person would use.
 */
const LEAF_ALIAS: Partial<Record<CategoryId, string>> = {
  documents: "Papers",
  design: "Graphics",
};

/** Extensions that mean "someone works here" even when the file type says otherwise. */
const CODE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "rs", "go", "java", "kt", "swift", "c", "cc", "cpp", "h", "hpp",
  "cs", "rb", "php", "sh", "bash", "ps1", "sql", "css", "scss", "sass", "html", "vue", "svelte", "json", "yml", "yaml", "toml",
]);

const AREA_BY_CATEGORY: Map<CategoryId, HouseAreaDef> = (() => {
  const map = new Map<CategoryId, HouseAreaDef>();
  for (const area of HOUSE_AREAS) for (const category of area.categories) map.set(category, area);
  return map;
})();

export interface HouseLeaf {
  /** Folder name inside the area, e.g. `Sound Effects`. */
  name: string;
  /** Path relative to the root, e.g. `Organised/Media/Sound Effects`. */
  rel: string;
  /** Folders that move into it. */
  members: string[];
  files: number;
  bytes: number;
  /** True when this leaf folder already exists on disk. */
  existing: boolean;
}

export interface HouseAreaResult {
  id: string;
  name: string;
  rel: string;
  blurb: string;
  folders: number;
  files: number;
  bytes: number;
  leaves: HouseLeaf[];
  /** Folders that sit directly in the area (no leaf) — a single folder, or one named like the leaf. */
  loose: string[];
  existing: boolean;
  /** A folder that already had the area's name and became the area itself. */
  anchor?: string;
}

export interface HouseMove {
  /** Folder being moved, relative to the root. */
  from: string;
  /** Where it lands, relative to the root, without the folder's own name. */
  to: string;
  /** Full destination, e.g. `Organised/Media/Footage/Camera Roll`. */
  target: string;
  files: number;
  bytes: number;
  /** Why this folder belongs there — shown on the row. */
  reason: string;
  area: string;
}

export interface HouseStay {
  rel: string;
  reason: string;
}

export interface HousePlan {
  /** `Organised` — or the name of the house that already exists. */
  rootName: string;
  rootRel: string;
  houseExists: boolean;
  areas: HouseAreaResult[];
  moves: HouseMove[];
  stays: HouseStay[];
  /** Folders visible at the top of the root today, not counting the house. */
  before: number;
  /** Folders that will be visible there afterwards (the house, plus anything kept). */
  after: number;
  folders: number;
  files: number;
  bytes: number;
  /** Why the plan is empty, when it is. */
  empty?: string;
}

/**
 * The shape of the house.
 *
 * The trunk is not the only right answer: some people want one folder at the top
 * (`Organised/Media/Footage`), some want the areas themselves at the top
 * (`Media/Footage`), and some want a single level they can scan without opening
 * anything (`Organised/Footage`). Same content, three different structures.
 */
export type HouseShape = "rooted" | "areas" | "flat";

export interface HouseShapeDef {
  id: HouseShape;
  label: string;
  blurb: string;
  /** What the deepest folder will look like, for the picker. */
  example: string;
  /** Nothing is created above the areas. */
  flatTop?: boolean;
}

export const HOUSE_SHAPES: HouseShapeDef[] = [
  {
    id: "rooted",
    label: "One root",
    blurb: "Everything lives inside a single folder, grouped by area",
    example: "Organised / Media / Footage",
  },
  {
    id: "areas",
    label: "Areas at the top",
    blurb: "No wrapper — the areas are the top-level folders",
    example: "Media / Footage",
    flatTop: true,
  },
  {
    id: "flat",
    label: "One level",
    blurb: "A single folder holding every area’s folders, no area layer",
    example: "Organised / Footage",
  },
];

export const HOUSE_SHAPE_BY_ID = new Map(HOUSE_SHAPES.map((shape) => [shape.id, shape]));

export interface HouseOptions {
  /** The scan did not look inside the folders, so only names are known. */
  shallow?: boolean;
  /** v2.5 — the user protected this folder; it stays where it is. */
  isProtected?: (rel: string) => string | null;
  /** The root *is* the house (someone opened it) — describe it, do not fold it. */
  inside?: boolean;
}

const lower = (value: string) => value.replace(/\\/g, "/").toLowerCase();

/** `Videos` and `Video` are the same word for our purposes. */
function sameWord(a: string, b: string): boolean {
  const left = normalizeFolderName(a);
  const right = normalizeFolderName(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const singular = (value: string) =>
    value
      .replace(/ies$/, "y")
      .replace(/(ses|xes|ches|shes)$/, "s")
      .replace(/s$/, "");
  return singular(left) === singular(right);
}

/** True when `rel` is `parent` or lives under it. */
function under(rel: string, parent: string): boolean {
  const child = lower(rel);
  const base = lower(parent);
  return child === base || child.startsWith(`${base}/`);
}

const areaOfNode = (node: FolderNode): HouseAreaDef | undefined =>
  HOUSE_AREAS.find((area) => sameWord(area.name, node.name));

/**
 * Plans the house. Every folder at the top of the root, and every folder loose
 * inside the house, ends up in exactly one of `moves` or `stays`.
 */
export function buildHousePlan(
  files: AppFile[],
  root: string,
  tree: FolderTree,
  options: HouseOptions = {},
): HousePlan {
  const rootName = HOUSE_NAME;

  const topNodes = [...tree.nodes.values()].filter((node) => node.depth === 1);
  const existingHouse = topNodes.find((node) => sameWord(node.name, HOUSE_NAME)) ?? null;
  const rootRel = existingHouse?.rel ?? rootName;
  const inHouse = (rel: string) => Boolean(existingHouse) && rel.includes("/") && under(rel, rootRel) && rel.split("/").length === 2;

  const stays: HouseStay[] = [];

  /* ---- 0. what is at the top, and what is loose inside the house ---- */

  const units: FolderNode[] = [];
  for (const node of topNodes) {
    if (existingHouse && node.rel === existingHouse.rel) continue;
    if (isProtectedDirName(node.name) || protectedSegment(node.rel)) {
      stays.push({ rel: node.rel, reason: "a system or tool folder" });
      continue;
    }
    const protection = options.isProtected?.(node.rel) ?? null;
    if (protection) {
      stays.push({ rel: node.rel, reason: protection });
      continue;
    }
    units.push(node);
  }
  if (existingHouse) {
    for (const node of tree.nodes.values()) {
      if (!inHouse(node.rel)) continue;
      if (areaOfNode(node)) continue; // already an area
      units.push(node);
    }
  }

  const before = topNodes.filter((node) => node.rel !== rootRel).length;

  if (options.inside) {
    const areas = summarizeHouse(tree, "");
    const folders = areas.reduce((sum, area) => sum + area.folders, 0);
    const bytes = areas.reduce((sum, area) => sum + area.bytes, 0);
    return {
      rootName,
      rootRel: "",
      houseExists: true,
      areas,
      moves: [],
      stays,
      before,
      after: 1,
      folders,
      files: areas.reduce((sum, area) => sum + area.files, 0),
      bytes,
      empty: `This is the house — ${areas.length} areas, ${folders} folders.`,
    };
  }

  if (units.length === 0) {
    // Nothing left to fold: describe what is standing, so the card shows the
    // house instead of an empty box.
    const areas = existingHouse ? summarizeHouse(tree, rootRel) : [];
    return {
      rootName,
      rootRel,
      houseExists: Boolean(existingHouse),
      areas,
      moves: [],
      stays,
      before,
      after: before === 0 && existingHouse ? 1 : before,
      folders: areas.reduce((sum, area) => sum + area.folders, 0),
      files: areas.reduce((sum, area) => sum + area.files, 0),
      bytes: areas.reduce((sum, area) => sum + area.bytes, 0),
      empty:
        before === 0
          ? "Nothing at the top of this folder to tidy."
          : "Every folder here is already in the house.",
    };
  }

  /* ---- 1. what each folder is, from its name and from its contents ---- */

  interface Sense {
    files: number;
    bytes: number;
    categories: Map<CategoryId, number>;
    /** Extensions that say "source code", which `.ts`, `.mjs` and `.sql` alone do not. */
    code: number;
  }
  const senses = new Map<string, Sense>();
  const senseFor = (key: string): Sense => {
    const found = senses.get(key);
    if (found) return found;
    const fresh: Sense = { files: 0, bytes: 0, categories: new Map(), code: 0 };
    senses.set(key, fresh);
    return fresh;
  };

  const unitKeyOf = (rel: string) => {
    const parts = rel.split("/");
    if (existingHouse && parts.length > 1 && sameWord(parts[0], rootRel)) return parts.slice(0, 2).join("/");
    return parts[0];
  };

  for (const file of files) {
    const rel = relFolder(file.path, root);
    if (!rel) continue;
    const sense = senseFor(unitKeyOf(rel));
    sense.files += 1;
    sense.bytes += file.size;
    const { category } = classify(file);
    sense.categories.set(category, (sense.categories.get(category) ?? 0) + 1);
    if (CODE_EXTENSIONS.has(file.ext)) sense.code += 1;
  }

  const dominant = (sense: Sense): CategoryId | null => {
    let best: CategoryId | null = null;
    let bestCount = 0;
    for (const [category, count] of sense.categories) {
      if (count > bestCount) {
        best = category;
        bestCount = count;
      }
    }
    if (!best) return null;
    // A folder that is 40% images, 30% video and 30% audio is still media, but a
    // folder with no clear majority is left to its name.
    if (sense.files > 2 && bestCount / sense.files < 0.4) return null;
    return best;
  };

  interface Unit {
    node: FolderNode;
    sense: Sense;
    area: HouseAreaDef;
    /** Leaf folder name inside the area, or null when it belongs directly in the area. */
    leaf: string | null;
    reason: string;
  }

  const planned: Unit[] = [];
  for (const node of units) {
    const sense = senseFor(node.rel);
    const ownCategory = categoryOfFolderName(node.name);
    const purpose = purposeOfFolderName(node.name);
    // A folder of `.ts`, `.py` or `.html` is a project even when the extension
    // table calls one of those files a video or a document.
    const codey = sense.files >= 2 && sense.code / sense.files >= 0.5;
    const sensed: CategoryId | null = codey ? "code" : dominant(sense);
    const category = ownCategory ?? sensed;

    let area: HouseAreaDef | null = null;
    let leaf: string | null = null;
    let reason = "";

    // What is inside wins over a vague purpose word: "2023 photos" is not a
    // design asset, and "backup 2023" is not a project.
    const categoryWins =
      category !== null &&
      (category === "images" ||
        category === "videos" ||
        category === "audio" ||
        category === "archives" ||
        category === "installers") &&
      (purpose === null || purpose === "Assets" || purpose === "Projects" || purpose === "Documentation" || purpose === "Business");

    if (purpose && !categoryWins) {
      area = AREA_BY_ID.get(PURPOSE_AREA[purpose] ?? "") ?? null;
      leaf = purpose === "Projects" ? null : purpose;
      reason = `its name says ${purpose.toLowerCase()}`;
    }
    if (!area && category) {
      area = AREA_BY_CATEGORY.get(category) ?? null;
      leaf = category === "other" ? null : (LEAF_ALIAS[category] ?? categoryFolder(category));
      reason = ownCategory
        ? `it is a ${CATEGORY_BY_ID[category].noun} folder`
        : `mostly ${CATEGORY_BY_ID[category].noun} files inside`;
    }
    if (!area) {
      area = AREA_BY_ID.get("other")!;
      leaf = null;
      reason = sense.files === 0 ? "empty" : "no clear contents";
    }
    // A folder called `Media` that lives in Media would make `Media/Media`.
    if (leaf && sameWord(node.name, leaf)) leaf = null;
    if (sameWord(node.name, area.name)) leaf = null;
    if (leaf && sameWord(leaf, area.name)) leaf = null;

    planned.push({ node, sense, area, leaf, reason });
  }

  /* ---- 2. group into areas, then decide which leaves earn a layer ---- */

  const byArea = new Map<string, Unit[]>();
  for (const unit of planned) {
    const list = byArea.get(unit.area.id) ?? [];
    list.push(unit);
    byArea.set(unit.area.id, list);
  }

  // Names that cannot be used: everything on disk, plus everything we plan.
  const taken = new Set<string>([...tree.nodes.keys()]);

  const areas: HouseAreaResult[] = [];
  const moves: HouseMove[] = [];

  const reserve = (rel: string) => taken.add(lower(rel));

  const place = (unit: Unit, area: HouseAreaResult, parentRel: string, reason: string): boolean => {
    const target = `${parentRel}/${unit.node.name}`;
    const targetKey = lower(target);
    const sourceKey = lower(unit.node.rel);

    if (targetKey === sourceKey) {
      stays.push({ rel: unit.node.rel, reason: "already in place" });
      return false;
    }
    // Moving a folder into a place inside itself would eat it.
    if (parentRel !== unit.node.rel && under(parentRel, unit.node.rel)) {
      stays.push({ rel: unit.node.rel, reason: "it contains the house" });
      return false;
    }
    // Never overwrite, and never let Windows invent `name (2)`.
    if (taken.has(targetKey)) {
      stays.push({ rel: unit.node.rel, reason: `\u201c${unit.node.name}\u201d is already there` });
      return false;
    }
    reserve(target);
    area.folders += 1;
    area.files += unit.sense.files;
    area.bytes += unit.sense.bytes;
    moves.push({
      from: unit.node.rel,
      to: parentRel,
      target,
      files: unit.sense.files,
      bytes: unit.sense.bytes,
      reason,
      area: area.name,
    });
    return true;
  };

  for (const areaDef of HOUSE_AREAS) {
    const members = byArea.get(areaDef.id) ?? [];
    if (members.length === 0) continue;

    // A folder already called `Documents` becomes the Documents area instead of
    // landing inside a second one: the person's own folder, promoted.
    const anchor = members.find((unit) => sameWord(unit.node.name, areaDef.name)) ?? null;
    const areaRel = anchor ? `${rootRel}/${anchor.node.name}` : `${rootRel}/${areaDef.name}`;
    const area: HouseAreaResult = {
      id: areaDef.id,
      name: areaDef.name,
      rel: areaRel,
      anchor: anchor?.node.name,
      blurb: areaDef.blurb,
      folders: 0,
      files: 0,
      bytes: 0,
      leaves: [],
      loose: [],
      existing: taken.has(lower(areaRel)),
    };
    // The anchor reserves the area path by moving into it; everything else is
    // placed below. Reserving first would make the anchor look like a clash.
    if (anchor) place(anchor, area, rootRel, "it already has the area’s name");
    reserve(areaRel);

    interface Bucket {
      leaf: string | null;
      members: Unit[];
    }
    const buckets = new Map<string, Bucket>();
    for (const unit of members) {
      if (unit === anchor) continue;
      const key = unit.leaf ?? "";
      const bucket = buckets.get(key) ?? { leaf: unit.leaf, members: [] };
      bucket.members.push(unit);
      buckets.set(key, bucket);
    }

    // A leaf earns a layer when it holds two folders, when a folder *is* the
    // leaf's name, or when that leaf folder already exists on disk.
    const leafBuckets = [...buckets.values()]
      .filter((bucket) => bucket.leaf !== null)
      .filter(
        (bucket) =>
          bucket.members.length >= 2 ||
          bucket.members.some((unit) => sameWord(unit.node.name, bucket.leaf!)) ||
          taken.has(lower(`${areaRel}/${bucket.leaf}`)),
      )
      .sort((a, b) => b.members.length - a.members.length)
      .slice(0, 8);
    const keptLeaves = new Set(leafBuckets);

    // Folders with no leaf layer go straight into the area.
    for (const bucket of buckets.values()) {
      if (bucket.leaf !== null && keptLeaves.has(bucket)) continue;
      for (const unit of bucket.members) place(unit, area, areaRel, unit.reason);
    }

    for (const bucket of leafBuckets) {
      const leafName = bucket.leaf!;
      const leafRel = `${areaRel}/${leafName}`;
      const leafExists = taken.has(lower(leafRel));
      reserve(leafRel);

      // The folder that *is* the leaf becomes it instead of nesting inside it.
      const natural = bucket.members.find((unit) => sameWord(unit.node.name, leafName)) ?? null;
      const others = natural ? bucket.members.filter((unit) => unit !== natural) : bucket.members;
      if (natural) place(natural, area, areaRel, natural.reason);

      const leaf: HouseLeaf = {
        name: leafName,
        rel: leafRel,
        members: [],
        files: 0,
        bytes: 0,
        existing: leafExists,
      };
      for (const unit of others) {
        if (!place(unit, area, leafRel, unit.reason)) continue;
        leaf.members.push(unit.node.name);
        leaf.files += unit.sense.files;
        leaf.bytes += unit.sense.bytes;
      }
      if (leaf.members.length > 0) area.leaves.push(leaf);
    }

    if (area.folders > 0) areas.push(area);
  }

  // Anything the planner never placed still gets a reason on record.
  const movedFrom = new Set(moves.map((move) => lower(move.from)));
  for (const unit of planned) {
    const key = lower(unit.node.rel);
    if (movedFrom.has(key)) continue;
    if (stays.some((stay) => lower(stay.rel) === key)) continue;
    stays.push({ rel: unit.node.rel, reason: "already in place" });
  }

  const topLevelMoved = moves.filter((move) => !inHouse(move.from)).length;
  const folders = moves.length;
  const totalFiles = moves.reduce((sum, move) => sum + move.files, 0);
  const totalBytes = moves.reduce((sum, move) => sum + move.bytes, 0);

  return {
    rootName,
    rootRel,
    houseExists: Boolean(existingHouse),
    areas,
    moves: moves.sort((a, b) => b.files - a.files || a.target.localeCompare(b.target)),
    stays,
    before,
    after: Math.max(0, before - topLevelMoved) + 1,
    folders,
    files: totalFiles,
    bytes: totalBytes,
    empty: moves.length === 0 ? (options.shallow ? "Turn on “Subfolders” in the file list so the house can see inside these folders." : "Every folder at the top is already where it belongs.") : undefined,
  };
}

/**
 * Where a folder a *file* plan wants should live once the house exists:
 * `02_Images` → `Organised/Media/Images`, `06 Code` → `Organised/Projects/Code`.
 *
 * Without this a file run would open a fresh pile at the top of the root and the
 * house would be a one-off instead of the shape of the folder.
 */
export function housePathFor(folder: string, houseRoot: string, shape: HouseShape = "rooted"): string {
  const clean = folder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!clean) return clean;
  const [top, ...rest] = clean.split("/");

  const ownCategory = categoryOfFolderName(top);
  const purpose = purposeOfFolderName(top);
  let area: HouseAreaDef = AREA_BY_ID.get("other")!;
  let leaf: string | null = null;

  if (purpose) {
    area = AREA_BY_ID.get(PURPOSE_AREA[purpose] ?? "other")!;
    leaf = purpose === "Projects" ? null : purpose;
  } else if (ownCategory) {
    area = AREA_BY_CATEGORY.get(ownCategory) ?? area;
    leaf = ownCategory === "other" ? null : (LEAF_ALIAS[ownCategory] ?? categoryFolder(ownCategory));
  }
  // `Documents/Papers`, never `Documents/Documents`.
  if (leaf && sameWord(leaf, area.name)) leaf = null;
  // A planned folder called `Documents` belongs in Documents, not inside a
  // second one with the same name.
  if (leaf && sameWord(top, area.name)) leaf = null;

  // Flat: one level under the root, so the category — not the area — names the
  // folder: `Organised/Images`, never `Organised/Media/Images`.
  const layers = shape === "flat" ? [leaf ?? area.name] : [area.name, ...(leaf ? [leaf] : [])];
  return [houseRoot, ...layers, ...rest].filter(Boolean).join("/");
}

/**
 * What an existing house looks like: areas at the top, their leaves, and the
 * folders inside both. Used when there is nothing left to move.
 */
function summarizeHouse(tree: FolderTree, rootRel: string): HouseAreaResult[] {
  const children = (parent: string) => {
    // `""` is the root: its children are the depth-1 folders (and `"".split("/")`
    // is `[""]`, which would ask for depth 2).
    const depth = parent ? parent.split("/").length + 1 : 1;
    return [...tree.nodes.values()].filter((node) => node.depth === depth && lower(node.parent) === lower(parent));
  };
  const totals = (rel: string) => {
    let files = 0;
    let bytes = 0;
    for (const node of tree.nodes.values()) {
      if (!under(node.rel, rel)) continue;
      files += node.files;
      bytes += node.bytes;
    }
    return { files, bytes };
  };

  const areas: HouseAreaResult[] = [];
  for (const node of children(rootRel)) {
    const def = areaOfNode(node) ?? { id: lower(node.name), name: node.name, blurb: "", categories: [] };
    const kids = children(node.rel);
    const leaves: HouseLeaf[] = [];
    const loose: string[] = [];
    let folders = 0;
    for (const kid of kids) {
      const sub = children(kid.rel);
      if (sub.length >= 2) {
        const sums = totals(kid.rel);
        leaves.push({ name: kid.name, rel: kid.rel, members: sub.map((item) => item.name), files: sums.files, bytes: sums.bytes, existing: true });
        folders += sub.length;
      } else {
        loose.push(kid.name);
        folders += 1;
      }
    }
    const sums = totals(node.rel);
    areas.push({
      id: def.id,
      name: def.name,
      rel: node.rel,
      blurb: def.blurb,
      folders,
      files: sums.files,
      bytes: sums.bytes,
      leaves,
      loose,
      existing: true,
    });
  }
  return areas.sort(
    (a, b) => HOUSE_AREAS.findIndex((area) => area.id === a.id) - HOUSE_AREAS.findIndex((area) => area.id === b.id),
  );
}

/**
 * The same plan in another shape.
 *
 * Rather than teach the planner three geometries, the plan is re-shaped after it
 * is built: the folders, their areas and every move are the same, only the paths
 * above them change. Any move that would land on a name that is already taken in
 * the new shape is not attempted — it is recorded with the reason, so the card
 * can say "kept, the name is taken" instead of a run failing halfway.
 */
export function reshapeHouse(plan: HousePlan, shape: HouseShape, tree?: FolderTree): HousePlan {
  if (shape === "rooted" || !plan.rootRel) return plan;

  const taken = new Set<string>();
  for (const node of tree?.nodes.values() ?? []) taken.add(lower(node.rel));

  const strip = (rel: string): string => {
    const key = `${plan.rootRel}/`;
    return lower(rel).startsWith(lower(key)) ? rel.slice(key.length) : rel;
  };

  const stays = [...plan.stays];
  const kept = (rel: string, reason: string): void => {
    stays.push({ rel, reason });
  };

  if (shape === "areas") {
    // `Organised/Media/Footage` → `Media/Footage`. The areas become the top
    // level, so a move is refused when that name already stands there.
    const moves = plan.moves.filter((move) => {
      const target = strip(move.target);
      const top = target.split("/")[0];
      if (taken.has(lower(top)) && !lower(move.from).startsWith(lower(`${top}/`))) {
        kept(move.from, `\u201c${top}\u201d already exists at the top`);
        return false;
      }
      taken.add(lower(target));
      return true;
    });

    const renamed = new Set(moves.map((move) => lower(move.target)));
    return {
      ...plan,
      rootName: "",
      rootRel: "",
      areas: plan.areas.map((area) => ({
        ...area,
        rel: strip(area.rel),
        leaves: area.leaves.map((leaf) => ({ ...leaf, rel: strip(leaf.rel) })),
        folders: plan.moves.filter((move) => lower(move.to) === lower(area.rel) && renamed.has(lower(move.target))).length,
      })),
      moves: moves.map((move) => ({ ...move, to: strip(move.to), target: strip(move.target) })),
      stays,
      after: plan.areas.length,
      empty: moves.length === 0 ? plan.empty : undefined,
    };
  }

  // `flat`: drop the area layer. `Organised/Media/Footage` → `Organised/Footage`;
  // a folder that was sitting directly in an area keeps its name under the root.
  const moves = plan.moves.filter((move) => {
    const target = `${plan.rootRel}/${move.target.split("/").pop()}`;
    if (taken.has(lower(target))) {
      kept(move.from, `\u201c${move.target.split("/").pop()}\u201d is already at the top of ${plan.rootRel}`);
      return false;
    }
    taken.add(lower(target));
    return true;
  });

  const areas = plan.areas.map((area) => ({
    ...area,
    leaves: [],
    folders: moves.filter((move) => lower(move.target).startsWith(lower(`${plan.rootRel}/`)) && lower(move.to) === lower(area.rel)).length,
    rel: `${plan.rootRel}/${area.name}`,
  }));

  return {
    ...plan,
    areas,
    moves: moves.map((move) => {
      const name = move.target.split("/").pop() ?? move.target;
      return { ...move, to: plan.rootRel, target: `${plan.rootRel}/${name}` };
    }),
    stays,
    after: 1,
    empty: moves.length === 0 ? plan.empty : undefined,
  };
}

/** The moves that will actually run. */
export function runnableHouseMoves(plan: HousePlan): HouseMove[] {
  return plan.moves;
}

/**
 * The folders the house creates, deepest first — handed to `prune_empty_folders`
 * after an undo so the trunk does not stay behind as an empty husk.
 */
export function houseCreatedFolders(plan: HousePlan): string[] {
  const created = new Set<string>();
  created.add(plan.rootRel);
  for (const area of plan.areas) {
    created.add(area.rel);
    for (const leaf of area.leaves) created.add(leaf.rel);
    // An area that was a folder of its own goes back to the top on undo, so the
    // leaves it collected have to be pruned at their restored path too.
    if (area.anchor) {
      const inside = `${plan.rootRel}/${area.anchor}`;
      for (const leaf of area.leaves) {
        if (lower(leaf.rel).startsWith(`${lower(inside)}/`)) created.add(`${area.anchor}${leaf.rel.slice(inside.length)}`);
      }
    }
  }
  return [...created].sort((a, b) => b.split("/").length - a.split("/").length);
}
