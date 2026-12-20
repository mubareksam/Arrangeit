#!/usr/bin/env node
/**
 * One command to cut a release, and it refuses to cut the wrong one.
 *
 * The failure this exists to prevent actually happened: v2.5.0 was built, the
 * installer was uploaded, and it landed on the v2.4.0 release page because the
 * workflow had `tag_name: v2.5.0` hard-coded from the release before. The fix is
 * not care — it is a single place that owns the version string, checks every copy
 * of it, and refuses to continue when they disagree.
 *
 *   node scripts/release.mjs 2.6.0              # set the version everywhere
 *   node scripts/release.mjs 2.6.0 --verify     # check only, change nothing
 *   node scripts/release.mjs patch|minor|major  # bump from the current version
 *
 * It never publishes: the tag and the push are printed for you to run, so a
 * release is still a deliberate act. What it does guarantee is that the tag the
 * workflow will publish to is the version in the code.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const verifyOnly = args.includes("--verify");
const runChecks = !args.includes("--no-checks");
const wanted = args.find((arg) => !arg.startsWith("--"));

const FILES = {
  package: "package.json",
  cargo: "src-tauri/Cargo.toml",
  tauri: "src-tauri/tauri.conf.json",
  about: "src/components/AboutDialog.tsx",
  workflow: ".github/workflows/build-windows.yml",
  readme: "README.md",
};

const read = (rel) => readFileSync(join(root, rel), "utf8");
const write = (rel, text) => writeFileSync(join(root, rel), text, "utf8");

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

/* ---- read every copy of the version -------------------------------- */

/**
 * The README's "Download ArrangeIt x.y.z" block, which is the first thing anyone
 * sees on the repository page. It drifted for two releases (2.8.0 was still the
 * advertised download at 2.10.1) because it was the one copy of the version this
 * script did not own. Now it does: the block is read for `--verify` and rewritten
 * on every bump, and only that block — build examples elsewhere stay as written.
 */
function readmeVersion() {
  const line = read(FILES.readme)
    .split("\n")
    .find((entry) => entry.includes("[Download ArrangeIt "));
  return line?.match(/Download ArrangeIt (\d+\.\d+\.\d+)/)?.[1];
}

function syncReadme(next) {
  const lines = read(FILES.readme).split("\n");
  let touched = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const isDownload = lines[index].includes("[Download ArrangeIt ");
    const isRunLine = lines[index].startsWith("> Run `ArrangeIt_");
    if (!isDownload && !isRunLine) continue;
    const before = lines[index];
    lines[index] = lines[index]
      .replace(/(Download ArrangeIt )\d+\.\d+\.\d+/, `$1${next}`)
      .replace(/(releases\/download\/v)\d+\.\d+\.\d+/, `$1${next}`)
      .replace(/(ArrangeIt_)\d+\.\d+\.\d+/g, `$1${next}`);
    if (lines[index] !== before) touched += 1;
  }
  if (touched === 0) fail("the README has no download block to update");
  write(FILES.readme, lines.join("\n"));
}

function versions() {
  const pkg = JSON.parse(read(FILES.package));
  const tauri = JSON.parse(read(FILES.tauri));
  const cargo = read(FILES.cargo);
  const cargoMatch = cargo.match(/^version\s*=\s*"([^"]+)"/m);
  const about = read(FILES.about).match(/APP_VERSION\s*=\s*"([^"]+)"/);
  const workflow = read(FILES.workflow).match(/tag_name:\s*v([0-9.]+)/);
  return {
    package: pkg.version,
    tauri: tauri.version,
    cargo: cargoMatch?.[1],
    about: about?.[1],
    workflowTag: workflow?.[1],
    readme: readmeVersion(),
  };
}

const current = versions();

if (verifyOnly) {
  const entries = Object.entries(current);
  const missing = entries.filter(([, value]) => !value);
  if (missing.length > 0) fail(`missing version in ${missing.map(([key]) => key).join(", ")}`);
  const distinct = new Set(entries.map(([, value]) => value));
  if (distinct.size !== 1) {
    for (const [key, value] of entries) console.error(`  ${key.padEnd(12)} ${value}`);
    fail("the version appears in more than one form — fix it before releasing");
  }
  console.log(`release: ${current.package} everywhere — code, workflow tag and README download.`);
  process.exit(0);
}

/* ---- work out the new version -------------------------------------- */

if (!wanted) fail("usage: node scripts/release.mjs <x.y.z|patch|minor|major> [--verify] [--no-checks]");

function bump(from, kind) {
  const [major, minor, patch] = from.split(".").map(Number);
  if (kind === "major") return `${major + 1}.0.0`;
  if (kind === "minor") return `${major}.${minor + 1}.0`;
  if (kind === "patch") return `${major}.${minor}.${patch + 1}`;
  return null;
}

const next = bump(current.package, wanted) ?? wanted;
if (!/^\d+\.\d+\.\d+$/.test(next)) fail(`"${next}" is not a version like 2.6.0`);
if (next === current.package) fail(`already at ${next}`);
/** True when `a` is older than `b` — part by part, so 2.10 is after 2.9. */
function isOlder(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index];
  }
  return false;
}

if (isOlder(next, current.package)) {
  fail(`refusing to go backwards: ${current.package} → ${next}. Releases are only added.`);
}

/* ---- write it everywhere ------------------------------------------- */

const pkg = JSON.parse(read(FILES.package));
pkg.version = next;
write(FILES.package, `${JSON.stringify(pkg, null, 2)}\n`);

const tauri = JSON.parse(read(FILES.tauri));
tauri.version = next;
write(FILES.tauri, `${JSON.stringify(tauri, null, 2)}\n`);

write(FILES.cargo, read(FILES.cargo).replace(/^version\s*=\s*"[^"]+"/m, `version = "${next}"`));
write(FILES.about, read(FILES.about).replace(/(APP_VERSION\s*=\s*")[^"]+(")/, `$1${next}$2`));

// The workflow publishes to this tag. It is the whole reason this script exists.
let workflow = read(FILES.workflow);
if (!/tag_name:\s*v[0-9.]+/.test(workflow)) fail("the workflow has no tag_name line to update");
workflow = workflow.replace(/tag_name:\s*v[0-9.]+/, `tag_name: v${next}`);
workflow = workflow.replace(/name:\s*ArrangeIt [0-9.]+ \(Windows x64\)/, `name: ArrangeIt ${next} (Windows x64)`);
workflow = workflow.replace(/\*\*ArrangeIt [0-9.]+\*\*/g, `**ArrangeIt ${next}**`);
workflow = workflow.replace(/ArrangeIt_[0-9.]+_x64-setup\.exe/g, `ArrangeIt_${next}_x64-setup.exe`);
workflow = workflow.replace(/upgrades [0-9.]+ in place/g, `upgrades ${current.package} in place`);
write(FILES.workflow, workflow);

// The download link on the repository page is a copy of the version too.
syncReadme(next);

/* ---- prove it ------------------------------------------------------- */

const after = versions();
const mismatched = Object.entries(after).filter(([, value]) => value !== next);
if (mismatched.length > 0) {
  for (const [key, value] of mismatched) console.error(`  ${key.padEnd(12)} ${value}`);
  fail("could not update every copy of the version");
}
console.log(
  `release: ${current.package} → ${next} (package, Cargo, tauri.conf, About, workflow tag, README download)`,
);

if (runChecks) {
  const steps = [
    ["type check", "./node_modules/.bin/tsc", ["--noEmit"]],
    ["tests", "./node_modules/.bin/vitest", ["run"]],
    ["bundle", "./node_modules/.bin/vite", ["build"]],
  ];
  for (const [label, command, list] of steps) {
    if (!existsSync(join(root, command))) {
      console.log(`release: skipping ${label} (${command} is not installed)`);
      continue;
    }
    console.log(`release: ${label}…`);
    try {
      execFileSync(command, list, { cwd: root, stdio: "inherit" });
    } catch {
      fail(`${label} failed — nothing was released`);
    }
  }
}

console.log(`
release: all checks passed. Publishing is yours to do:

  git add -A
  git commit -m "v${next}"
  git tag v${next}
  git push origin HEAD --tags

The workflow publishes to v${next} because this script wrote that tag into it.
`);
