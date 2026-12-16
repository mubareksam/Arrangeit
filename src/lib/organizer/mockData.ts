/**
 * Demo dataset used by the browser build (and by `npm run dev` before a folder
 * is picked). It is deliberately messy: duplicate photos, two copies of the same
 * invoice, near-identical audio takes and a couple of collisions — exactly the
 * situations the planner has to handle.
 */

import { classify, extOf, uid } from "./engine";
import type { AppFile, FolderStyle, LogEntry } from "./types";

export const DEMO_ROOT = "C:\\Users\\Sam\\Desktop";

type Seed = [
  name: string,
  folder: string,
  size: number,
  modified: string,
  extra?: Partial<AppFile>,
];

const SEEDS: Seed[] = [
  // ---- photos -------------------------------------------------------
  ["beach-2019.jpg", "Inbox", 4_410_112, "2019-07-14T10:22:00", { width: 4032, height: 3024, hash: "9f2c17ab44de01c3" }],
  ["beach-2019 (1).jpg", "Downloads", 4_410_112, "2019-07-14T10:24:00", { width: 4032, height: 3024, hash: "9f2c17ab44de01c3" }],
  ["sunset.png", "Inbox", 1_820_416, "2023-05-02T19:41:00", { width: 3840, height: 2160, hash: "3ba90c11d2e7f540" }],
  ["sunset-final.png", "Inbox", 1_910_208, "2023-05-02T20:03:00", { width: 3840, height: 2160, hash: "ab1290cd7741b9e2" }],
  ["IMG_0421.HEIC", "Camera Roll", 3_120_640, "2024-11-02T08:15:00", { width: 4032, height: 3024, hash: "c41e88ab21d09f37" }],
  ["IMG_0421.HEIC", "Inbox", 3_120_640, "2024-11-02T08:15:00", { width: 4032, height: 3024, hash: "c41e88ab21d09f37" }],
  ["mountain-banner.webp", "Downloads", 720_896, "2022-01-18T12:00:00", { width: 2560, height: 1440 }],
  ["team-photo.jpg", "Inbox", 2_640_000, "2024-03-22T17:30:00", { width: 3000, height: 2000, hash: "77f0aa3182bc9e15" }],
  ["screenshot-2024-10-11.png", "Desktop", 480_512, "2024-10-11T09:12:00", { width: 1920, height: 1080 }],
  ["logo-draft.svg", "Projects", 42_112, "2023-09-01T14:45:00", { width: 512, height: 512 }],
  ["portrait-scan.tiff", "Archive", 26_400_000, "2022-08-05T11:02:00", { width: 6000, height: 8000 }],
  ["wallhaven-8k.jpg", "Downloads", 12_800_512, "2025-01-09T21:19:00", { width: 7680, height: 4320 }],

  // ---- the pile: a Downloads that never got cleaned up --------------
  // These exist so the demo looks like a real Downloads folder — a couple of
  // dozen folders, one per abandoned idea — and so "the house" has something
  // to fold.
  ["hawassa-trip-1.jpg", "2022 Photos", 2_180_304, "2022-02-11T09:20:00", { width: 4000, height: 3000 }],
  ["hawassa-trip-2.jpg", "2022 Photos", 2_440_192, "2022-02-11T09:26:00", { width: 4000, height: 3000 }],
  ["whoosh-01.wav", "sfx whooshes", 1_920_512, "2023-04-02T12:10:00", { duration: 3 }],
  ["whoosh-02.wav", "sfx whooshes", 2_010_368, "2023-04-02T12:11:00", { duration: 3 }],
  ["ArrangeItSetup-2.0.0.exe", "Installers", 78_643_200, "2025-03-01T10:00:00"],
  ["OBS-Studio.exe", "Installers", 92_274_688, "2025-02-14T18:40:00"],
  ["brief-northwind.pdf", "Client briefs", 412_672, "2024-05-06T11:00:00"],
  ["brief-halcyon.pdf", "Client briefs", 388_096, "2024-06-18T15:30:00"],
  ["invoice-2023-07.pdf", "Invoices 2023", 164_864, "2023-07-31T09:00:00"],
  ["invoice-2023-08.pdf", "Invoices 2023", 171_008, "2023-08-31T09:00:00"],
  ["drone-adama.mp4", "Drone footage", 402_653_184, "2024-09-19T16:45:00", { duration: 186 }],
  ["drone-sodere.mp4", "Drone footage", 318_767_104, "2024-10-02T08:05:00", { duration: 142 }],
  ["rig-test.blend", "Blender scenes", 62_914_560, "2024-11-20T21:15:00"],
  ["Inter-Regular.ttf", "Font packs", 1_118_208, "2023-01-22T14:00:00"],
  ["archive-2021.zip", "Archive 2021", 1_284_096_000, "2022-01-04T10:00:00"],
  ["idea-voice-01.m4a", "Voice notes", 918_528, "2024-12-11T19:12:00", { duration: 41 }],
  ["moodboard-01.png", "Moodboard refs", 3_284_992, "2024-04-04T13:20:00", { width: 2400, height: 1600 }],
  ["moodboard-02.png", "Moodboard refs", 3_012_608, "2024-04-04T13:22:00", { width: 2400, height: 1600 }],
  ["index.ts", "Website rebuild", 8_192, "2025-01-15T09:30:00"],
  ["app.ts", "Website rebuild", 24_576, "2025-01-15T09:40:00"],
  ["old-laptop.zip", "Old laptop", 2_147_483_648, "2021-06-30T17:00:00"],

  // ---- video --------------------------------------------------------
  ["launch-demo.mp4", "Projects", 128_400_000, "2024-06-12T16:00:00", { duration: 214, width: 1920, height: 1080 }],
  ["launch-demo-final.mp4", "Projects", 141_200_000, "2024-06-14T09:32:00", { duration: 218, width: 1920, height: 1080 }],
  ["family-trip.mov", "Archive", 842_000_000, "2023-12-28T19:05:00", { duration: 512, width: 3840, height: 2160 }],
  ["screen-recording.webm", "Desktop", 18_600_000, "2025-02-02T13:40:00", { duration: 96, width: 2560, height: 1440 }],

  // ---- audio --------------------------------------------------------
  ["Midnight Drive.mp3", "Inbox", 8_400_000, "2024-02-14T22:10:00", { duration: 214 }],
  ["01 - midnight drive.mp3", "Downloads", 8_450_000, "2024-02-14T22:12:00", { duration: 215 }],
  ["midnight drive (remaster).mp3", "Inbox", 9_100_000, "2024-08-01T22:10:00", { duration: 218 }],
  ["Lo-fi Beat.wav", "Projects", 42_000_000, "2023-11-20T18:22:00", { duration: 238 }],
  ["lofi beat.wav", "Projects", 41_500_000, "2023-11-20T18:30:00", { duration: 236 }],
  ["Podcast Ep 12.m4a", "Downloads", 62_000_000, "2025-01-22T07:00:00", { duration: 2_640 }],
  ["voice-note-2024-05-06.m4a", "Inbox", 1_240_000, "2024-05-06T15:18:00", { duration: 64 }],

  // ---- documents ----------------------------------------------------
  [
    "invoice-march.pdf",
    "Inbox",
    184_320,
    "2024-03-30T10:00:00",
    { hash: "5d1180fa33bb7c02", textPreview: "INVOICE #2024-0311\nArrangeIt Ltd.\nTotal due: $1,284.00\nNet 30" },
  ],
  ["invoice-march copy.pdf", "Downloads", 184_320, "2024-03-30T10:02:00", { hash: "5d1180fa33bb7c02" }],
  ["Q3 roadmap.docx", "Projects", 96_256, "2024-07-08T09:15:00", { textPreview: "Q3 Roadmap\n1. Ship duplicate finder\n2. Folder styles\n3. Undo safety net" }],
  ["budget-2025.xlsx", "Documents", 1_180_672, "2025-01-03T08:00:00"],
  ["notes.txt", "Desktop", 4_200, "2025-02-11T23:58:00", { textPreview: "remember to\n- move the raw photos off C:\n- back up invoices\n- delete the 8k wallpaper (12 MB!)" }],
  ["README.md", "Projects", 2_140, "2024-12-01T12:00:00", { textPreview: "# ArrangeIt\nLocal-first file organizer.\nRust + Tauri 2 + React." }],
  ["thesis-final-v7.pdf", "Documents", 8_240_128, "2023-06-18T17:45:00"],

  // ---- archives -----------------------------------------------------
  ["project-backup.zip", "Archive", 240_000_000, "2024-04-01T00:00:00", { hash: "e0c1bb4499aa1204" }],
  ["project-backup (2).zip", "Downloads", 240_000_000, "2024-04-01T00:05:00", { hash: "e0c1bb4499aa1204" }],
  ["assets.rar", "Archive", 96_000_000, "2023-02-14T13:30:00"],

  // ---- code ---------------------------------------------------------
  ["engine.ts", "Projects", 18_432, "2025-02-09T10:10:00", { textPreview: "export function arrangePreview(files, rule) {\n  return files.map(...)\n}" }],
  ["App.tsx", "Projects", 42_048, "2025-02-09T11:22:00"],
  // A compiled program: these artefacts only work while they sit together.
  ["tool.c", "Projects", 12_288, "2025-02-09T12:00:00"],
  ["tool.obj", "Projects", 86_016, "2025-02-09T12:01:00"],
  ["tool.pdb", "Projects", 348_160, "2025-02-09T12:01:00"],
  ["tool.exe", "Projects", 1_240_576, "2025-02-09T12:01:30"],
  ["SDL2.dll", "Projects", 2_187_264, "2024-03-02T09:00:00"],
  ["installer.msi", "Downloads", 84_000_000, "2024-09-19T16:00:00"],

  // ---- folders that are a flat pile, one level up --------------------
  // These are what "Organise folders" is for: coherent contents, no container.
  ["render-final.mp4", "Renders", 24_000_000, "2023-08-14T10:00:00"],
  ["render-draft.mp4", "Renders", 18_000_000, "2023-08-12T10:00:00"],
  ["flythrough.mov", "Renders", 31_000_000, "2023-09-02T10:00:00"],
  ["capture-01.mp4", "Screen recordings", 12_000_000, "2023-09-11T09:00:00"],
  ["capture-02.mp4", "Screen recordings", 9_400_000, "2023-09-12T09:00:00"],
  ["beach.jpg", "2023 Photos", 4_200_000, "2023-07-02T10:00:00"],
  ["harbour.jpg", "2023 Photos", 3_800_000, "2023-07-03T10:00:00"],

  // Three folders that only differ by one word — "Similar" groups them into SFX/.
  ["boom-01.wav", "sfx booms", 1_240_000, "2023-05-02T10:00:00"],
  ["boom-02.wav", "sfx booms", 1_180_000, "2023-05-02T10:05:00"],
  ["whoosh-01.wav", "sfx fx", 640_000, "2023-05-03T10:00:00"],
  ["typo-01.wav", "sfx typo", 210_000, "2023-05-04T10:00:00"],

  // One piece of work, four kinds of file, three folders: the case that only a
  // *related files* view catches. Nothing shares an extension or a companion.
  ["acme_brief.pdf", "Client briefs", 620_000, "2024-05-02T09:00:00"],
  ["acme_logo.png", "Moodboard refs", 880_000, "2024-05-03T10:00:00"],
  ["acme_deck.pdf", "Documents", 2_100_000, "2024-05-04T15:30:00"],
  ["acme_pitch.mp4", "Renders", 42_000_000, "2024-05-06T11:00:00"],

  // A structure somebody built themselves — two clients, the same two kinds of
  // work each. This is the shape "Learn from this folder" is meant to read.
  ["acme_contract.pdf", "Clients/Acme/Contracts", 320_000, "2024-05-07T09:00:00"],
  ["acme_invoice.pdf", "Clients/Acme/Invoices", 240_000, "2024-05-07T10:00:00"],
  ["beta_invoice.pdf", "Clients/Beta/Invoices", 280_000, "2024-05-08T09:00:00"],
  ["beta_brief.docx", "Clients/Beta/Briefs", 96_000, "2024-05-08T10:00:00"],
];

/**
 * Folders the demo starts with that hold nothing. Some are deliberate (`src`,
 * `assets`), some are husks — the empty-folder review exists to tell them apart.
 */
export const MOCK_EMPTY_DIRS = ["Old Renders", "Scratch", "untitled folder", "src", "assets", "Portfolio/2023"];

function seedToFile([name, folder, size, modified, extra]: Seed, index: number): AppFile {
  return {
    id: uid(`file${index}`),
    name,
    path: `${DEMO_ROOT}\\${folder === "Desktop" ? "" : `${folder}\\`}${name}`,
    folder,
    ext: extOf(name),
    size,
    kind: classify(name),
    modified,
    ...extra,
  };
}

export const MOCK_FILES: AppFile[] = SEEDS.map(seedToFile);

/** Every folder the demo "disk" contains, with the files sitting directly in it. */
export const MOCK_FOLDERS: { name: string; count: number; bytes: number }[] = [
  // Top-level names only: `Clients/Acme/Contracts` still appears as `Clients` in
  // the folder list, the way Explorer shows it, while the tree keeps the nesting.
  ...new Set(SEEDS.map(([, folder]) => folder.split("/")[0])),
]
  .filter((name) => name !== "Desktop")
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  .map((name) => {
    const files = MOCK_FILES.filter((f) => f.folder === name || f.folder.startsWith(`${name}/`));
    return { name, count: files.length, bytes: files.reduce((sum, f) => sum + f.size, 0) };
  });

/** Pre-seeded activity so the log tab is never empty on first paint. */
export const DEMO_LOG: LogEntry[] = [
  {
    id: "log-seed-1",
    at: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
    kind: "scan",
    message: "Scanned Desktop",
    detail: `${MOCK_FILES.length} files · ${(MOCK_FILES.reduce((s, f) => s + f.size, 0) / 1e9).toFixed(2)} GB`,
  },
  {
    id: "log-seed-2",
    at: new Date(Date.now() - 1000 * 60 * 41).toISOString(),
    kind: "duplicate",
    message: "7 duplicate groups found",
    detail: "4 byte-identical · 2 audio · 1 image · 308 MB reclaimable",
  },
];

/** Two folders ship pre-styled so the folder tab demonstrates a saved state. */
export const DEMO_FOLDER_STYLES: Record<string, FolderStyle> = {
  Projects: {
    folder: "Projects",
    glyph: "star",
    color: "#38bdf8",
    tooltip: "ArrangeIt · active projects",
    hideSystemFiles: true,
  },
  Archive: {
    folder: "Archive",
    glyph: "briefcase",
    color: "#94a3b8",
    tooltip: "ArrangeIt · cold storage",
    hideSystemFiles: true,
  },
};

export const MOCK_LOG = DEMO_LOG;
