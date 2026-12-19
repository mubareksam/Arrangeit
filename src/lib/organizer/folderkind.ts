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
