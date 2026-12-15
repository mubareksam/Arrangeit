/**
 * What a file *is*, in more detail than its kind.
 *
 * `FileKind` answers "image / video / audio / document / archive / code / other",
 * which is enough to colour a row and not nearly enough to file it: `.mov` is a
 * video, `.psd` is not just an "image", `.ttf` is not a document, `.blend` is not
 * "other", and `.mdb` is neither code nor a document. Everything below exists so
 * that no file reaches a folder called *Other* while its type is perfectly well
 * known.
 *
 * Two levels, on purpose:
 *
 *   subtype  — tiny, precise ("spreadsheet", "subtitle", "vector", "font")
 *   category — the folder a person would actually make (12 of them, no more)
 *
 * The subtype is what the UI explains ("spreadsheet — .xlsx"), the category is
 * what becomes a folder. That keeps classification detailed without exploding a
 * mixed folder into fifteen near-empty directories.
 */

import type { AppFile, FileKind } from "./types";

export type CategoryId =
  | "images"
  | "videos"
  | "audio"
  | "documents"
  | "code"
  | "design"
  | "models"
  | "fonts"
  | "data"
  | "archives"
  | "installers"
  | "other";

export interface Category {
  id: CategoryId;
  /** The folder name a fresh structure uses. */
  folder: string;
  /** Singular noun for prose: "a video file", "design work". */
  noun: string;
  /** What a person might already have called this folder. */
  synonyms: string[];
}

export const CATEGORIES: Category[] = [
  {
    id: "images",
    folder: "Images",
    noun: "image",
    synonyms: ["images", "image", "pictures", "picture", "photos", "photo", "pics", "pic", "img", "screenshots", "gallery", "camera roll", "camera"],
  },
  {
    id: "videos",
    folder: "Videos",
    noun: "video",
    synonyms: ["videos", "video", "movies", "movie", "films", "film", "clips", "clip", "footage", "recordings"],
  },
  {
    id: "audio",
    folder: "Audio",
    noun: "audio",
    synonyms: ["audio", "music", "sounds", "sound", "songs", "tracks", "recordings", "voice notes", "voice"],
  },
  {
    id: "documents",
    folder: "Documents",
    noun: "document",
    synonyms: ["documents", "document", "docs", "doc", "paperwork", "papers", "text", "office", "letters"],
  },
  {
    id: "code",
    folder: "Code",
    noun: "code",
    synonyms: ["code", "codes", "source", "sources", "src", "scripts", "projects", "repos", "repositories", "development"],
  },
  {
    id: "design",
    folder: "Design",
    noun: "design file",
    synonyms: ["design", "designs", "working files", "artwork", "creatives", "layouts", "graphics", "psd"],
  },
  {
    id: "models",
    folder: "3D & CAD",
    noun: "3D model",
    synonyms: ["3d", "3d models", "models", "cad", "cad files", "blender", "meshes", "scenes"],
  },
  {
    id: "fonts",
    folder: "Fonts",
    noun: "font",
    synonyms: ["fonts", "font", "typefaces", "type"],
  },
  {
    id: "data",
    folder: "Data",
    noun: "data file",
    synonyms: ["data", "dataset", "datasets", "databases", "database", "db", "exports"],
  },
  {
    id: "archives",
    folder: "Archives",
    noun: "archive",
    synonyms: ["archives", "archive", "zips", "zip", "compressed", "packages", "backups", "backup"],
  },
  {
    id: "installers",
    folder: "Installers",
    noun: "installer",
    synonyms: ["installers", "installer", "setup", "setups", "apps", "software", "programs"],
  },
  {
    id: "other",
    folder: "Other",
    noun: "file",
    synonyms: ["other", "misc", "miscellaneous", "unsorted", "todo", "inbox", "keep"],
  },
];

export const CATEGORY_BY_ID: Record<CategoryId, Category> = Object.fromEntries(
  CATEGORIES.map((category) => [category.id, category]),
) as Record<CategoryId, Category>;

/** Everything we can name. `subtype` is only ever used for explanation. */
const TABLE: { category: CategoryId; subtype: string; exts: string[] }[] = [
  /* ---- images ------------------------------------------------------- */
  {
    category: "images",
    subtype: "raster",
    exts: ["jpg", "jpeg", "jpe", "jfif", "png", "gif", "webp", "bmp", "tif", "tiff", "heic", "heif", "avif", "jp2", "jxl", "ico", "cur", "wbmp", "pbm", "pgm", "ppm", "pnm", "exr", "hdr"],
  },
  {
    category: "images",
    subtype: "camera raw",
    exts: ["raw", "cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "dng", "orf", "rw2", "raf", "pef", "srw", "x3f", "3fr", "fff", "iiq", "mrw"],
  },
  { category: "images", subtype: "vector", exts: ["svg", "svgz", "wmf", "emf", "sketch"] },

  /* ---- video -------------------------------------------------------- */
  {
    category: "videos",
    subtype: "video",
    exts: ["mp4", "m4v", "mkv", "mov", "qt", "avi", "wmv", "asf", "webm", "flv", "f4v", "mpg", "mpeg", "mpe", "m2v", "mts", "m2ts", "ts", "vob", "3gp", "3g2", "ogv", "rm", "rmvb", "divx", "xvid", "dv", "mxf", "r3d", "braw"],
  },
  { category: "videos", subtype: "sequence / project", exts: ["prproj", "aep", "aepx", "veg", "fcpxml", "drp", "kdenlive", "mlt", "imovieproj", "camproj", "braw"] },
  { category: "videos", subtype: "subtitle", exts: ["srt", "vtt", "ass", "ssa", "sub", "idx", "sbv", "ttml", "dfxp"] },

  /* ---- audio -------------------------------------------------------- */
  {
    category: "audio",
    subtype: "audio",
    exts: ["mp3", "wav", "wave", "flac", "aac", "ogg", "oga", "opus", "m4a", "m4b", "wma", "aiff", "aif", "aifc", "alac", "ape", "wv", "tta", "dsf", "dff", "amr", "au", "snd", "caf", "gsm", "ra"],
  },
  { category: "audio", subtype: "session / MIDI", exts: ["als", "alp", "ptx", "pts", "ptf", "cpr", "npr", "flp", "logicx", "band", "rpp", "rpp-bak", "song", "mx4", "mx5", "mid", "midi", "smf", "sf2", "sfz"] },
  { category: "audio", subtype: "sample / plugin", exts: ["asd", "reapeaks", "peak", "pk", "vst", "vst3", "dll-audio"] },

  /* ---- documents ---------------------------------------------------- */
  {
    category: "documents",
    subtype: "document",
    exts: ["pdf", "doc", "docx", "docm", "dot", "dotx", "rtf", "odt", "ott", "txt", "text", "md", "markdown", "rst", "tex", "bib", "pages", "wp", "wpd", "wps", "abw", "zabw", "log", "nfo", "readme"],
  },
  { category: "documents", subtype: "spreadsheet", exts: ["xls", "xlsx", "xlsm", "xlsb", "xlt", "xltx", "csv", "tsv", "ods", "ots", "numbers", "gnumeric"] },
  { category: "documents", subtype: "presentation", exts: ["ppt", "pptx", "pptm", "pps", "ppsx", "pot", "potx", "odp", "otp", "key", "sxi"] },
  { category: "documents", subtype: "ebook", exts: ["epub", "mobi", "azw", "azw3", "kfx", "fb2", "djvu", "ibooks", "lit", "pdb-ebook", "cbz", "cbr", "cb7"] },
  { category: "documents", subtype: "form", exts: ["xps", "oxps", "xfdf", "fdf"] },

  /* ---- code --------------------------------------------------------- */
  {
    category: "code",
    subtype: "source",
    exts: ["ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "pyw", "pyi", "go", "java", "kt", "kts", "scala", "groovy", "c", "h", "cc", "cpp", "cxx", "hpp", "hxx", "cs", "vb", "fs", "rb", "php", "swift", "m", "mm", "lua", "pl", "pm", "r", "jl", "dart", "ex", "exs", "erl", "hrl", "clj", "cljs", "lisp", "scm", "hs", "ml", "nim", "zig", "v", "sol", "asm", "s", "sh", "bash", "zsh", "fish", "ps1", "psm1", "bat", "cmd", "sql", "html", "htm", "xhtml", "css", "scss", "sass", "less", "styl", "vue", "svelte", "astro", "elm", "tpl", "twig", "ejs", "hbs", "pug", "jade"],
  },
  {
    category: "code",
    subtype: "project file",
    exts: ["sln", "csproj", "vbproj", "fsproj", "vcxproj", "vcproj", "makefile", "mk", "cmake", "gradle", "pom", "gemfile", "rakefile", "dockerfile", "containerfile", "cargo-toml", "toml", "ini", "cfg", "conf", "config", "env", "properties", "plist", "lock", "gitignore", "gitattributes", "editorconfig", "yml", "yaml", "json", "json5", "jsonl", "ndjson", "xml", "xsd", "xsl", "xslt", "dtd", "proto", "graphql", "gql", "prisma"],
  },
  {
    category: "code",
    subtype: "build output",
    exts: ["exe", "dll", "obj", "o", "a", "lib", "pdb", "ilk", "exp", "map", "class", "jar", "war", "ear", "pyc", "pyo", "pyd", "so", "dylib", "bundle", "apk", "aab", "ipa", "appx", "msix", "wasm", "wat", "beam", "elc", "rlib", "rmeta", "dSYM"],
  },

  /* ---- design ------------------------------------------------------- */
  { category: "design", subtype: "design source", exts: ["psd", "psb", "ai", "eps", "indd", "idml", "indt", "sketch-design", "fig", "xd", "afdesign", "afphoto", "afpub", "cdr-design", "cdx", "cpt", "xcf", "kra", "ora", "clip", "sai", "sai2", "paint", "procreate", "swiftshader", "aseprite", "ase-sprite"] },
  { category: "design", subtype: "design asset", exts: ["abr", "pat", "ase", "act", "gradient", "csh", "asl", "sbsar", "mockup", "lrtemplate", "xmp", "dng-profile", "cube", "3dl", "icc", "icm"] },

  /* ---- 3D & CAD ------------------------------------------------------ */
  { category: "models", subtype: "3D scene", exts: ["blend", "blend1", "max", "mb", "ma", "c4d", "fbx", "obj-model", "dae", "gltf", "glb", "usd", "usda", "usdc", "usdz", "abc", "lwo", "lws", "3ds", "3mf", "stl", "ply", "step", "stp", "iges", "igs", "vrm", "x3d"] },
  { category: "models", subtype: "CAD", exts: ["dwg", "dxf", "dwt", "dws", "skp", "rvt", "rfa", "ifc", "ipt", "iam", "sldprt", "sldasm", "slddrw", "catpart", "catproduct", "prt", "asm-drawing", "f3d", "f3z", "shapr", "gcode", "nc", "tap"] },
  { category: "models", subtype: "texture", exts: ["hdr-image", "exr-texture", "tga", "dds", "ktx", "ktx2", "basis", "tex", "mtl", "sbs", "spp", "marmoset", "ztl", "zpr"] },

  /* ---- fonts -------------------------------------------------------- */
  { category: "fonts", subtype: "font", exts: ["ttf", "otf", "ttc", "otc", "woff", "woff2", "eot", "pfb", "pfm", "afm", "fon", "fnt", "bdf", "pcf", "dfont", "suit"] },

  /* ---- data --------------------------------------------------------- */
  { category: "data", subtype: "database", exts: ["db", "sqlite", "sqlite3", "db3", "mdb", "accdb", "accde", "frm", "ibd", "myd", "myi", "dbf", "sdf", "realm", "edb", "ldf", "mdf"] },
  { category: "data", subtype: "dataset", exts: ["parquet", "avro", "orc", "feather", "arrow", "hdf5", "h5", "hdf", "npy", "npz", "pkl", "pickle", "joblib", "mat", "rds", "rdata", "sav", "dta", "sas7bdat", "xpt", "bson", "dump", "bak", "sql-dump", "gpkg", "shp", "shx", "geojson", "kml", "kmz", "gpx", "osm", "pbf"] },
  { category: "data", subtype: "notebook", exts: ["ipynb", "rmd", "qmd", "nb", "cdf", "sav-notebook"] },

  /* ---- archives ------------------------------------------------------ */
  {
    category: "archives",
    subtype: "archive",
    exts: ["zip", "rar", "7z", "tar", "gz", "gzip", "tgz", "bz2", "tbz2", "xz", "txz", "zst", "lz", "lzma", "lz4", "cab", "arj", "lzh", "ace", "z", "cpio", "rpm-src", "deb-src", "pkg-archive", "xar", "sit", "sitx", "zoo", "war-archive", "jar-archive"],
  },
  { category: "archives", subtype: "split archive", exts: ["z01", "z02", "z03", "r00", "r01", "part1", "part2", "001"] },
  { category: "archives", subtype: "disk image", exts: ["iso", "img", "dmg", "vhd", "vhdx", "vmdk", "qcow2", "bin-image", "cue", "nrg", "mdf-image", "toast", "wim", "esd", "swm"] },

  /* ---- installers ---------------------------------------------------- */
  { category: "installers", subtype: "installer", exts: ["msi", "msixbundle", "appx", "msu", "exe-installer", "pkg", "mpkg", "deb", "rpm", "appimage", "flatpak", "snap", "run", "apks", "xapk", "dmg-installer", "jar-installer"] },

  /* ---- other (still named) ------------------------------------------- */
  { category: "other", subtype: "shortcut", exts: ["lnk", "url", "webloc", "desktop", "website"] },
  { category: "other", subtype: "certificate / key", exts: ["pem", "crt", "cer", "der", "p12", "pfx", "key", "pub", "gpg", "asc", "jks", "keystore"] },
  { category: "other", subtype: "torrent / link", exts: ["torrent", "magnet", "meta4", "metalink"] },
];

/** extension → { category, subtype } */
export const EXT_INFO: Record<string, { category: CategoryId; subtype: string }> = (() => {
  const map: Record<string, { category: CategoryId; subtype: string }> = {};
  for (const group of TABLE) {
    for (const ext of group.exts) {
      if (!map[ext]) map[ext] = { category: group.category, subtype: group.subtype };
    }
  }
  return map;
})();

/** Last resort when the extension is not in the table at all. */
const KIND_CATEGORY: Record<FileKind, CategoryId> = {
  image: "images",
  video: "videos",
  audio: "audio",
  document: "documents",
  archive: "archives",
  code: "code",
  other: "other",
};

export interface Classification {
  category: CategoryId;
  subtype: string;
  /** True when the table recognised the extension itself. */
  known: boolean;
}

/** What this file is, as precisely as we can say it. */
export function classify(file: Pick<AppFile, "ext" | "kind">): Classification {
  const hit = file.ext ? EXT_INFO[file.ext] : undefined;
  if (hit) return { category: hit.category, subtype: hit.subtype, known: true };
  return { category: KIND_CATEGORY[file.kind] ?? "other", subtype: file.kind === "other" ? "unknown" : file.kind, known: false };
}

/** The folder a category gets in a fresh structure. */
export function categoryFolder(category: CategoryId): string {
  return CATEGORY_BY_ID[category].folder;
}

function folderKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const CATEGORY_FOLDER_KEYS = new Set(CATEGORIES.map((category) => folderKey(category.folder)));

/** True when the leaf is one of the twelve canonical folder names. */
export function isCategoryFolderName(name: string): boolean {
  return CATEGORY_FOLDER_KEYS.has(folderKey(name));
}

/* ------------------------------------------------------------------ */
/* Reading folder names back                                           */
/* ------------------------------------------------------------------ */

/** `03_Bounces & Mixes` → `bounces mixes` */
export function normalizeFolderName(name: string): string {
  return name
    // `03_Code`, `1 Documents` — a numbering prefix, not a name. Two digits at
    // most: `2024 Photos` is a year group, not folder number 2024.
    .replace(/^\d{1,2}[\s._-]+/, "")
    .replace(/\s*[-–—]\s*copy(\s*\(\d+\))?$/i, "")
    .replace(/\s*\(\d+\)$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u024f&]+/g, " ")
    .trim();
}

/** Singularise the last word so `Photos` and `Photo` agree. */
function singular(word: string): string {
  if (word.length > 3 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 3 && /(ses|xes|zes|ches|shes)$/.test(word)) return word.slice(0, -2);
  if (word.length > 2 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

const SYNONYM_INDEX: Map<string, CategoryId> = (() => {
  const map = new Map<string, CategoryId>();
  for (const category of CATEGORIES) {
    map.set(normalizeFolderName(category.folder), category.id);
    for (const synonym of category.synonyms) {
      const key = normalizeFolderName(synonym);
      if (key && !map.has(key)) map.set(key, category.id);
    }
  }
  return map;
})();

/**
 * Words that qualify a category folder without changing it: `Code New`,
 * `Fonts Backup`, `Design v2`. A year is deliberately *not* one of these —
 * `2024 Photos` is a group of photos, not the photos folder, and treating it as
 * the latter would file fresh images into a year bucket.
 */
const QUALIFIERS = /^(new|old|copy|backup|bak|final|temp|tmp|current|latest|misc|archive|archived|work|working|files|stuff|v\d+)$/;
const DETERMINERS = new Set(["my", "our", "the", "all", "some", "this", "that"]);

/**
 * Reads a *folder* name and says which category it holds — the heart of "reuse
 * what already exists".
 *
 * Strict on purpose. A name matches when it is a category synonym (`Photos`,
 * `src`, `Codes`), or when every remaining word is one (`Source Code`). Anything
 * with a free-form word — `Summer Campaign`, `2024 Photos`, `Client Work` — is a
 * project or a group, and returns null. Being loose here files new images into a
 * year folder, which is worse than creating a clean container.
 */
export function categoryOfFolderName(name: string): CategoryId | null {
  const key = normalizeFolderName(name);
  if (!key) return null;

  const direct = SYNONYM_INDEX.get(key);
  if (direct) return direct;

  const words = key
    .split(/\s+/)
    .filter((word) => word && !DETERMINERS.has(word) && !QUALIFIERS.test(word));
  if (words.length === 0) return null;

  const found = new Set<CategoryId>();
  for (const word of words) {
    const hit = SYNONYM_INDEX.get(word) ?? SYNONYM_INDEX.get(singular(word));
    if (!hit) return null;
    found.add(hit);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** Categories two folder names share, for merge decisions. */
export function sameCategory(a: string, b: string): boolean {
  const left = categoryOfFolderName(a);
  return left !== null && left === categoryOfFolderName(b);
}
