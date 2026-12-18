/**
 * Performance gate: the analysis pipeline has to stay interactive on a big
 * folder.
 *
 * This exists because 2.5 shipped a quadratic duplicate/insight pass that froze
 * the window for nine seconds at 2 000 files and for minutes at 20 000 — and
 * nobody noticed until a real folder hit it, because the demo data is 81 files.
 * A gate that measures the same functions the app runs, on synthetic data nobody
 * has to collect, is the only thing that keeps it fixed.
 *
 * Budgets are wall-clock on whatever machine runs them, so they sit several times
 * above a laptop measurement: a tripwire for accidental quadratic work, not a
 * microbenchmark.
 */

import { buildInsights, findDuplicates, DEFAULT_DUPLICATE_OPTIONS, similarityBuckets } from "../src/lib/organizer/engine";
import { buildTree } from "../src/lib/organizer/tree";
import { classifyEmptyFolders } from "../src/lib/organizer/empty";
import { detectProjects } from "../src/lib/organizer/projects";
import { detectNamingIssues } from "../src/lib/organizer/naming";
import type { AppFile } from "../src/lib/organizer/types";

/** Deterministic PRNG so a failure can always be reproduced. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const KINDS: { kind: AppFile["kind"]; ext: string; words: string[] }[] = [
  { kind: "image", ext: "jpg", words: ["IMG", "photo", "screenshot", "render", "cover"] },
  { kind: "video", ext: "mp4", words: ["clip", "export", "reel", "take"] },
  { kind: "audio", ext: "mp3", words: ["track", "voice", "mix", "podcast"] },
  { kind: "document", ext: "pdf", words: ["invoice", "contract", "brief", "report"] },
  { kind: "archive", ext: "zip", words: ["backup", "assets", "bundle"] },
  { kind: "code", ext: "ts", words: ["index", "utils", "api", "store"] },
  { kind: "other", ext: "bin", words: ["data", "raw", "dump"] },
];

/** A folder that looks like a real one: mixed kinds, repeated names, many photos. */
function syntheticFiles(count: number): { files: AppFile[]; dirs: string[]; root: string } {
  const rand = mulberry32(0x5eed);
  const root = "C:\\Users\\sam\\Downloads";
  const folders: string[] = [];
  for (let i = 0; i < 40; i += 1) folders.push(`set-${i % 12}\\batch-${i}`);

  const files: AppFile[] = [];
  for (let i = 0; i < count; i += 1) {
    const pick = KINDS[Math.floor(rand() * KINDS.length)];
    const word = pick.words[Math.floor(rand() * pick.words.length)];
    const index = Math.floor(rand() * 400);
    const month = 1 + Math.floor(rand() * 12);
    const day = 1 + Math.floor(rand() * 28);
    const folder = folders[Math.floor(rand() * folders.length)];
    // Roughly one file in eight carries a name that also exists elsewhere, which
    // is what makes the fuzzy-name pass do real work.
    const repeated = rand() < 0.12;
    const name = repeated
      ? `${word}-${index}.${pick.ext}`
      : `${word}-2024-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}-${index}.${pick.ext}`;
    const file: AppFile = {
      id: `f${i}`,
      name,
      path: `${root}\\${folder}\\${name}`,
      folder: `${root}\\${folder}`,
      ext: pick.ext,
      size: 20_000 + Math.floor(rand() * 8_000_000),
      kind: pick.kind,
      modified: `2024-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T09:00:00Z`,
    };
    if (pick.kind === "image") {
      // Two common phone resolutions and one odd one: a big bucket of identical
      // frame sizes is exactly the case that used to go quadratic.
      const frame = rand() < 0.6 ? [4032, 3024] : rand() < 0.8 ? [1920, 1080] : [800, 600];
      file.width = frame[0];
      file.height = frame[1];
    }
    if (pick.kind === "audio" || pick.kind === "video") file.duration = Math.floor(rand() * 900);
    files.push(file);
  }
  return { files, dirs: folders, root };
}

interface Result {
  name: string;
  ms: number;
  budget: number;
}

/**
 * Budgets are given for 20 000 files and scaled down for the smaller run. They
 * sit a few times above a laptop measurement: enough headroom that a shared CI
 * runner does not flake, tight enough that anything quadratic (the 2.5 bug was
 * 9 s at 2 000 and over five minutes at 20 000) fails immediately.
 */
function budgetAt(size: number, at20k: number): number {
  return Math.round(at20k * (0.3 + 0.7 * (size / 20_000)));
}

function time(name: string, budget: number, run: () => void): Result {
  const started = performance.now();
  run();
  return { name, ms: Math.round(performance.now() - started), budget };
}

export function run(): void {
  const sizes = [2_000, 20_000];
  const results: Result[] = [];

  for (const size of sizes) {
    const { files, dirs, root } = syntheticFiles(size);
    const budget = (at20k: number): number => budgetAt(size, at20k);

    results.push(
      time(`buildTree @${size}`, budget(400), () => buildTree(files, root, dirs)),
      time(`detectProjects @${size}`, budget(800), () => detectProjects(files, root, { companions: "exclude" })),
      time(`detectNamingIssues @${size}`, budget(300), () => detectNamingIssues(files)),
      time(`similarityBuckets @${size}`, budget(700), () => similarityBuckets(files, 85)),
      time(`findDuplicates @${size}`, budget(700), () => findDuplicates(files, DEFAULT_DUPLICATE_OPTIONS)),
    );

    // Everything the Insights panel needs, assembled the way App.tsx does it.
    const tree = buildTree(files, root, dirs);
    const groups = findDuplicates(files, DEFAULT_DUPLICATE_OPTIONS);
    const empties = classifyEmptyFolders(tree, { keep: [], scaffoldNames: [], skip: () => false });
    const projects = detectProjects(files, root, { companions: "exclude" });
    results.push(
      time(`classifyEmptyFolders @${size}`, budget(200), () => classifyEmptyFolders(tree, { keep: [], scaffoldNames: [], skip: () => false })),
      time(`buildInsights @${size}`, budget(1200), () =>
        buildInsights(files, [], groups, new Set<string>(), { empties, projects }),
      ),
    );
  }

  const width = Math.max(...results.map((r) => r.name.length));
  let failed = 0;
  console.log("\n  analysis                         measured   budget");
  console.log("  " + "-".repeat(width + 22));
  for (const result of results) {
    const over = result.ms > result.budget;
    if (over) failed += 1;
    console.log(
      `  ${result.name.padEnd(width)}  ${String(result.ms).padStart(7)} ms  ${String(result.budget).padStart(6)} ms  ${over ? "FAIL" : "ok"}`,
    );
  }

  if (failed > 0) {
    console.error(
      `\n${failed} analysis step${failed === 1 ? "" : "s"} over budget. ` +
        "The window freezes when this happens — look for a loop over every file inside a loop over every file.\n",
    );
    process.exitCode = 1;
    return;
  }
  console.log("\nAll analysis steps inside budget.\n");
}
