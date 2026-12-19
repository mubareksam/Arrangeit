/**
 * What is this folder *for*?
 *
 * A folder's icons should say something true about its contents, so instead of
 * cycling colours we read the folder: the files inside it (at any depth) are
 * counted by discipline, and a few marker files are worth more than a naming
 * convention — `package.json` or `Cargo.toml` means code no matter what else is
 * in there, `*.prproj` means an edit, `*.blend` means a scene.
 *
 * Everything here is local and cheap: counts and a small table of extensions.
 */

import type { AppFile } from "./types";

export type FolderKind =
  | "code"
  | "graphics"
  | "video"
  | "audio"
  | "documents"
  | "scenes"
  | "archives"
  | "mixed";

export interface FolderRead {
  kind: FolderKind;
  /** Human label for the detected kind — "Code", "Graphics", "Mixed". */
  label: string;
  /** One short sentence of evidence: "24 .ts files · package.json". */
  evidence: string;
  /** Id of the `STYLE_PRESETS` entry that suits this kind. */
  presetId: string;
  /** Files found at or below the folder. */
  files: number;
  /** Files whose extension we could classify. */
  classified: number;
  /** 0–1: how much of the classified content belongs to the winning kind. */
  share: number;
  /** The extensions that decided it, most common first. */
  extensions: { ext: string; count: number }[];
}

const KIND_LABEL: Record<FolderKind, string> = {
  code: "Code",
  graphics: "Graphics",
  video: "Video",
  audio: "Audio",
  documents: "Documents",
  scenes: "3D & scenes",
  archives: "Archives",
  mixed: "Mixed",
};

/** Which style preset tells the truth about each kind. */
export const KIND_PRESET: Record<FolderKind, string> = {
  code: "code",
  graphics: "images",
  video: "video",
  audio: "audio",
  documents: "docs",
  scenes: "projects",
  archives: "archive",
  mixed: "projects",
};

/** Extension → kind. Anything absent is counted, but does not vote. */
const KIND_BY_EXT: Record<string, FolderKind> = {};

function teach(kind: FolderKind, list: string): void {
  for (const ext of list.split(" ")) if (ext) KIND_BY_EXT[ext] = kind;
}

teach(
  "code",
  "js mjs cjs ts mts cts tsx jsx py rs go java kt kts c h cc cpp cxx hpp hh cs rb php swift m mm sh bash zsh ps1 bat cmd sql vue svelte astro lua r dart scala clj ex exs erl hs ml fs zig nim pl pm html htm css scss sass less styl toml yaml yml json jsonc graphql proto dockerfile",
);
teach("graphics", "psd psb ai indd xd fig sketch afdesign afphoto svg png jpg jpeg gif webp tif tiff bmp heic raw cr2 cr3 nef arw dng orf rw2 eps icns ico");
teach("video", "mp4 m4v mov mkv avi webm wmv flv mpg mpeg prproj aep aepx drp fcpxml braw r3d crm");
teach("audio", "wav mp3 flac aiff aif aifc ogg oga m4a aac opus wma als flp logicx ptx sess rpp cpr npr");
teach("documents", "pdf doc docx xls xlsx xlsm ppt pptx csv tsv txt md markdown rtf odt ods odp epub mobi pages numbers key tex");
teach("scenes", "blend fbx obj stl gltf glb 3ds dae max ma mb ztl usd usda usdc usdz abc houdini hip hipnc c4d sproj uasset umap");
teach("archives", "zip 7z rar tar gz tgz bz2 xz zst iso dmg pkg msi cab");

/**
 * Files that answer the question on their own. Weight 6 is deliberately larger
 * than a handful of stray files: a repo with a README and two PDFs is still a
 * repo.
 */
const MARKERS: { name: string; kind: FolderKind; weight: number }[] = [
  { name: "package.json", kind: "code", weight: 6 },
  { name: "cargo.toml", kind: "code", weight: 6 },
  { name: "go.mod", kind: "code", weight: 6 },
  { name: "pyproject.toml", kind: "code", weight: 6 },
  { name: "requirements.txt", kind: "code", weight: 5 },
  { name: "tsconfig.json", kind: "code", weight: 4 },
  { name: "pom.xml", kind: "code", weight: 6 },
  { name: "build.gradle", kind: "code", weight: 6 },
  { name: "gemfile", kind: "code", weight: 6 },
  { name: "composer.json", kind: "code", weight: 6 },
  { name: "cmakelists.txt", kind: "code", weight: 6 },
  { name: "makefile", kind: "code", weight: 3 },
  { name: "dockerfile", kind: "code", weight: 4 },
  { name: "vite.config.ts", kind: "code", weight: 3 },
  { name: ".gitignore", kind: "code", weight: 2 },
];

const normalise = (path: string): string => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

/** Is this file at or below the folder? */
function inside(filePath: string, folder: string): boolean {
  const path = normalise(filePath);
  return path.startsWith(`${folder}\\`);
}

const baseNameOf = (path: string): string => path.replace(/\\+$/, "").split(/[\\/]/).pop() ?? path;

/**
 * Reads one folder. `files` is the scan; a folder outside the scan simply has
 * nothing to read, which is reported honestly rather than guessed at.
 */
interface Tally {
  kind: FolderRead["kind"];
  counts: Map<FolderKind, number>;
  extCounts: Map<string, number>;
  markers: { name: string; kind: FolderKind }[];
  found: number;
  classified: number;
}

function tally(): Tally {
  return { kind: "mixed", counts: new Map(), extCounts: new Map(), markers: [], found: 0, classified: 0 };
}

function add(t: Tally, file: AppFile): void {
  t.found += 1;
  const name = file.name.toLowerCase();
  const marker = MARKERS.find((entry) => entry.name === name);
  if (marker) {
    t.counts.set(marker.kind, (t.counts.get(marker.kind) ?? 0) + marker.weight);
    if (!t.markers.some((entry) => entry.kind === marker.kind)) t.markers.push({ name: file.name, kind: marker.kind });
  }
  const ext = (file.ext || "").toLowerCase();
  const kind = KIND_BY_EXT[ext];
  if (!kind) return;
  t.classified += 1;
  t.counts.set(kind, (t.counts.get(kind) ?? 0) + 1);
  t.extCounts.set(ext, (t.extCounts.get(ext) ?? 0) + 1);
}

function finish(t: Tally): FolderRead {
  const total = [...t.counts.values()].reduce((sum, count) => sum + count, 0);
  const ranked = [...t.counts.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked[0];
  const second = ranked[1];

  const extensions = [...t.extCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([ext, count]) => ({ ext, count }));

  if (!top || total === 0) {
    return {
      kind: "mixed",
      label: KIND_LABEL.mixed,
      evidence: t.found === 0 ? "nothing here yet" : `${t.found} file${t.found === 1 ? "" : "s"} we can’t place`,
      presetId: KIND_PRESET.mixed,
      files: t.found,
      classified: t.classified,
      share: 0,
      extensions,
    };
  }

  const share = top[1] / total;
  // An even split is a real answer: say "Mixed", do not pretend one won.
  const contested = Boolean(second) && share <= 0.5;
  const kind: FolderKind = contested ? "mixed" : top[0];

  const parts: string[] = [];
  const topExt = extensions[0];
  if (topExt) parts.push(`${topExt.count} .${topExt.ext} file${topExt.count === 1 ? "" : "s"}`);
  if (extensions[1] && !contested) parts.push(`${extensions[1].count} .${extensions[1].ext}`);
  const marker = t.markers[0];
  if (marker) parts.push(marker.name);
  if (contested && second) parts.push(`${KIND_LABEL[top[0]].toLowerCase()} + ${KIND_LABEL[second[0]].toLowerCase()}`);
  if (t.classified === 0 && t.found > 0) parts.push(`${t.found} unclassified`);

  return {
    kind,
    label: KIND_LABEL[kind],
    evidence: parts.join(" · ") || "nothing to go on",
    presetId: KIND_PRESET[kind],
    files: t.found,
    classified: t.classified,
    share: contested ? share : Math.min(1, share),
    extensions,
  };
}

/**
 * Reads one folder. `files` is the scan; a folder outside the scan simply has
 * nothing to read, which is reported honestly rather than guessed at.
 */
export function readFolder(files: AppFile[], folderPath: string): FolderRead {
  const folder = normalise(folderPath);
  const t = tally();
  if (folder) for (const file of files) if (inside(file.path, folder)) add(t, file);
  return finish(t);
}

/**
 * Reads many folders at once in a single pass.
 *
 * Doing this folder-by-folder is F×N comparisons — 200 ms for 30 folders of
 * 20 000 files — and this runs while the Folders tab is being painted. Walking
 * each file's own ancestors collapses that to one map lookup per level.
 */
export function readFolders(files: AppFile[], folderPaths: string[]): Record<string, FolderRead> {
  const out: Record<string, FolderRead> = {};
  const watch = new Map<string, Tally>();
  for (const path of folderPaths) {
    const key = normalise(path);
    if (!key || watch.has(key)) continue;
    watch.set(key, tally());
  }

  if (watch.size > 0) {
    for (const file of files) {
      let dir = file.path.replace(/\//g, "\\");
      let cut = dir.lastIndexOf("\\");
      dir = cut > 0 ? dir.slice(0, cut) : "";
      while (dir) {
        const entry = watch.get(dir.toLowerCase());
        if (entry) add(entry, file);
        cut = dir.lastIndexOf("\\");
        dir = cut > 0 ? dir.slice(0, cut) : "";
      }
    }
  }

  for (const path of folderPaths) {
    const t = watch.get(normalise(path));
    out[path] = t ? finish(t) : finish(tally());
  }
  return out;
}

/** The folder's own name, for labels that must not be a full path. */
export const folderName = baseNameOf;

/* ------------------------------------------------------------------ */
/* Which look fits                                                     */
/* ------------------------------------------------------------------ */

/**
 * Words in a folder's own name that say more than its contents do.
 *
 * `Backup 2023` holds documents; it is not a documents folder. `Receipts` holds
 * PDFs and scans; it is finance. The name is the user's own word for the thing,
 * so it wins where it is specific, and the contents decide the rest.
 */
const NAME_HINTS: { words: string[]; presetId: string; label: string }[] = [
  { words: ["backup", "backups", "bak", "restore", "snapshot"], presetId: "backup", label: "a backup" },
  { words: ["temp", "tmp", "cache", "junk", "trash", "scratch", "old"], presetId: "temp", label: "temporary" },
  { words: ["invoice", "invoices", "receipt", "receipts", "tax", "taxes", "bank", "finance", "payslip", "payslips"], presetId: "finance", label: "finance" },
  { words: ["contract", "contracts", "agreement", "agreements", "legal"], presetId: "docs", label: "paperwork" },
  { words: ["client", "clients", "customer", "customers"], presetId: "projects", label: "client work" },
  { words: ["footage", "b-roll", "broll", "dailies", "clips", "camera"], presetId: "footage", label: "footage" },
  { words: ["render", "renders", "export", "exports", "final", "finals", "delivered", "delivery"], presetId: "delivery", label: "finished work" },
  { words: ["wip", "draft", "drafts", "work in progress", "in progress"], presetId: "wip", label: "work in progress" },
  { words: ["template", "templates", "preset", "presets"], presetId: "templates", label: "templates" },
  { words: ["font", "fonts", "type", "typography"], presetId: "fonts", label: "fonts" },
  { words: ["texture", "textures", "material", "materials", "pattern", "patterns"], presetId: "design", label: "design assets" },
  { words: ["screenshot", "screenshots", "capture", "captures", "screen grabs"], presetId: "screenshots", label: "screen grabs" },
  { words: ["scan", "scans", "scanned", "paperwork"], presetId: "scans", label: "scans" },
  { words: ["archive", "archived", "cold", "cold storage", "older"], presetId: "archive", label: "an archive" },
  { words: ["music", "song", "songs", "album", "albums", "mix", "mixes", "stems", "sfx", "sound", "sounds", "foley"], presetId: "audio", label: "sound" },
  { words: ["series", "season", "seasons", "episode", "episodes"], presetId: "series", label: "a series" },
  { words: ["game", "games", "saves", "savegames", "mods"], presetId: "games", label: "games" },
  { words: ["travel", "trip", "trips", "flight", "flights", "boarding", "holiday"], presetId: "travel", label: "travel" },
  { words: ["photo", "photos", "shoot", "shoots", "raw", "jpegs"], presetId: "photos", label: "photos" },
  { words: ["private", "personal", "secret", "id", "passport", "keys"], presetId: "secure", label: "private" },
  { words: ["home", "house", "recipes", "family"], presetId: "home", label: "home" },
  { words: ["project", "projects", "repo", "repos", "src", "code", "app"], presetId: "code", label: "code" },
  { words: ["reference", "references", "inspiration", "moodboard", "mood"], presetId: "ideas", label: "references" },
];

const words = (name: string): string[] =>
  name
    .toLowerCase()
    .replace(/[_.-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);

export interface StyleSuggestion {
  presetId: string;
  /** Why this look, in the user's own terms. */
  reason: string;
  /** True when the name decided it, false when the contents did. */
  fromName: boolean;
}

/**
 * The look that fits this folder best.
 *
 * Name first, because a person's own word is the strongest signal there is;
 * contents second; and when neither speaks, "Projects" — plain and honest, not a
 * confident guess.
 */
export function suggestStyle(read: FolderRead, folderName: string): StyleSuggestion {
  const tokens = words(folderName);
  const joined = tokens.join(" ");
  for (const hint of NAME_HINTS) {
    for (const word of hint.words) {
      const hit = word.includes(" ") ? joined.includes(word) : tokens.includes(word) || tokens.includes(`${word}s`);
      if (!hit) continue;
      // A name that says "backup" wins over contents that say "documents"; a name
      // that says "old" only wins when there is content to describe.
      if (read.files === 0 && hint.presetId === "temp") continue;
      return { presetId: hint.presetId, reason: `its name says ${hint.label}`, fromName: true };
    }
  }

  if (read.kind !== "mixed" && read.files > 0) {
    return {
      presetId: read.presetId,
      reason: `it looks like ${read.label.toLowerCase()} — ${read.evidence}`,
      fromName: false,
    };
  }

  return {
    presetId: "projects",
    reason: read.files === 0 ? "nothing inside yet" : "a mix of things, so a neutral look",
    fromName: false,
  };
}
