/**
 * Files that must never move.
 *
 * ArrangeIt rewrites a folder, so the one thing it cannot afford is to be clever
 * about something the OS owns. Two separate ideas live here:
 *
 *  - **never move** — Windows boots, updates and user profiles depend on these
 *    (`bootmgr`, `pagefile.sys`, `desktop.ini`, `*.sys`, `*.efi`, …), and a
 *    repository or tool cache stops working when its internals are shuffled
 *    (`node_modules`, `.git`, `__pycache__`, `.venv`, …).
 *  - **never descend** — scanning into `Windows`, `$RECYCLE.BIN`,
 *    `System Volume Information` or `node_modules` is slow and pointless.
 *
 * The same names are honoured in the Rust scanner (so they never even appear),
 * and again in the planner (so a protected file can never be dragged out of a
 * folder by a rule that happens to match it). Belt and braces: the second check
 * is what protects files that already sit in the folder being arranged.
 */

import type { AppFile } from "./types";

export type ProtectionLevel = "critical" | "system" | "noise";

export interface Protection {
  level: ProtectionLevel;
  reason: string;
}

/** Directories the planner will not walk into and will not rearrange. */
export const PROTECTED_DIRS: string[] = [
  // Windows itself
  "windows",
  "winnt",
  "program files",
  "program files (x86)",
  "programdata",
  "appdata",
  "application data",
  "recovery",
  "boot",
  "perflogs",
  "config.msi",
  "msocache",
  "$windows.~bt",
  "$windows.~ws",
  "$recycle.bin",
  "system volume information",
  "$sysreset",
  "windows.old",
  // version control and tool caches — moving anything inside breaks the tool
  ".git",
  ".svn",
  ".hg",
  ".bzr",
  "node_modules",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".turbo",
  ".parcel-cache",
  ".venv",
  "venv",
  "__pycache__",
  ".tox",
  ".nox",
  ".gradle",
  ".idea",
  ".vscode",
  ".vs",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  "obj",
  "bin",
];

const PROTECTED_DIR_SET = new Set(PROTECTED_DIRS);

/** Boot files, registry hives, page files, shell metadata. */
const CRITICAL_FILES = new Set([
  "bootmgr",
  "bootnxt",
  "boot.ini",
  "bcd",
  "ntldr",
  "ntdetect.com",
  "io.sys",
  "msdos.sys",
  "config.sys",
  "autoexec.bat",
  "system.ini",
  "win.ini",
  "pagefile.sys",
  "hiberfil.sys",
  "swapfile.sys",
  "dumpstack.log",
  "desktop.ini",
  "thumbs.db",
  "ehthumbs.db",
  "thumbs.db:encryptable",
  ".ds_store",
  ".localized",
  ".dropbox",
  ".dropbox.attr",
  ".sync",
]);

const CRITICAL_EXTENSIONS = new Set([
  "sys",
  "drv",
  "efi",
  "cpl",
  "ocx",
  "mui",
  "chk",
  "clb",
  "manifest",
]);

/** `ntuser.dat`, `ntuser.dat.LOG1`, `NTUSER.INI` … */
const CRITICAL_PREFIXES = ["ntuser.", "usrclass.", "bootstat."];

const NOISE_PREFIXES = ["~$", ".~lock.", ".~"];

const NOISE_EXTENSIONS = new Set(["tmp", "temp", "crdownload", "part", "partial", "download", "lock"]);

export function isProtectedDirName(name: string): boolean {
  return PROTECTED_DIR_SET.has(name.trim().toLowerCase());
}

/** Path segments of a relative path that we refuse to descend into. */
export function protectedSegment(rel: string): string | null {
  for (const segment of rel.split(/[\\/]+/)) {
    if (segment && isProtectedDirName(segment)) return segment;
  }
  return null;
}

/**
 * Why this file must be left alone, or null when it is ordinary content.
 * `rel` is the file's folder relative to the arranged root ("" for the root).
 */
export function protectionOf(file: Pick<AppFile, "name" | "ext">, rel = ""): Protection | null {
  const blocked = protectedSegment(rel);
  if (blocked) {
    return { level: "critical", reason: `inside “${blocked}”, which the system or a tool owns` };
  }

  const lower = file.name.toLowerCase();

  if (CRITICAL_FILES.has(lower)) {
    return { level: "critical", reason: "Windows / shell metadata" };
  }
  if (CRITICAL_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return { level: "critical", reason: "user profile registry file" };
  }
  if (NOISE_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return { level: "noise", reason: "temporary or lock file" };
  }

  const ext = (file.ext || "").toLowerCase();
  if (CRITICAL_EXTENSIONS.has(ext)) {
    return { level: "system", reason: `Windows driver (${ext === "" ? "no extension" : `.${ext}`})` };
  }
  if (NOISE_EXTENSIONS.has(ext)) {
    return { level: "noise", reason: `unfinished download or temp file (.${ext})` };
  }
  if (lower.startsWith(".") && !/^\.[a-z0-9]+$/i.test(lower.split(".").pop() ?? "")) {
    // `.gitignore` is content and may move; `.git` (a directory) never appears
    // here. Dotfiles with no extension at all are almost always tool state.
    return null;
  }
  if (lower.startsWith(".") && !lower.includes(".", 1)) {
    return { level: "noise", reason: "tool state file" };
  }

  return null;
}

/** A short, stable label for the report. */
export function protectionLabel(protection: Protection): string {
  return protection.level === "critical" ? "System file" : protection.level === "system" ? "Driver" : "Temporary";
}
