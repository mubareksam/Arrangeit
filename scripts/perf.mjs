#!/usr/bin/env node
/**
 * Runs the analysis performance gate (see `scripts/perf-entry.ts`).
 *
 * The engine is TypeScript and this repository has no build step for Node, so the
 * entry point is bundled with esbuild — which Vite already depends on — and
 * imported as plain ESM. No loader flags, works on the Windows CI runner exactly
 * as it does locally.
 */

import { build } from "esbuild";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const dir = await mkdtemp(path.join(tmpdir(), "arrangeit-perf-"));
const outfile = path.join(dir, "perf-entry.mjs");

try {
  await build({
    entryPoints: [path.join(process.cwd(), "scripts", "perf-entry.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    outfile,
    logLevel: "warning",
  });
  const module = await import(pathToFileURL(outfile).href);
  module.run();
} finally {
  await rm(dir, { recursive: true, force: true });
}
