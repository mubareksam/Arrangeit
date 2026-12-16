/**
 * Protection the user owns.
 *
 * `protected.ts` is the hard floor: Windows itself, drivers, `.git`,
 * `node_modules`. It is not editable and it should not be. This module is the
 * other half — *"never touch this folder"* — for the folders that matter to a
 * person but look ordinary to a program: a client's delivery, a photo library
 * someone else curates, a folder they are mid-way through.
 *
 * Rules:
 *
 *  - protection **inherits** by default (`C:\Clients\Acme` covers everything
 *    inside it), unless the entry says `shallow: true`;
 *  - a protection always carries a **reason** when the user gave one, and that
 *    reason is what appears in `protectedFiles` and in Insights;
 *  - system entries are read-only copies for display — they are never written to
 *    the settings file and never removed by the UI;
 *  - matching is path-based and case-insensitive, Windows-style, and a trailing
 *    `\*` / segment `*` works as a wildcard.
 *
 * Pure: the planner calls `findProtection(path, entries)` and gets an entry or
 * null. Persistence is `settings.ts`.
 */

import { isProtectedDirName, protectedSegment } from "./protected";
import type { ProtectionEntry, Settings } from "./settings";

export const SYSTEM_SOURCE = "system" as const;

/** `C:\Clients\Acme\` → `c:\clients\acme` */
export function normalizePath(path: string): string {
  return (path || "")
    .replace(/\//g, "\\")
    .replace(/\\+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function isSystemEntry(entry: ProtectionEntry): boolean {
  return entry.source === SYSTEM_SOURCE;
}

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

const wildcardMatch = (path: string, pattern: string): boolean => {
  if (!pattern.includes("*")) return false;
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i").test(path);
};

/** True when `path` is `entry.path` or lives inside it (unless shallow). */
export function entryCovers(entry: ProtectionEntry, path: string): boolean {
  const target = normalizePath(path);
  const rule = normalizePath(entry.path);
  if (!target || !rule) return false;
  if (wildcardMatch(target, rule)) return true;
  if (target === rule) return true;
  if (entry.shallow) return false;
  return target.startsWith(`${rule}\\`);
}

/**
 * The first protection that covers this path — the user's own first, then the
 * system rules, so a user entry's reason is the one shown.
 */
export function findProtection(path: string, entries: ProtectionEntry[], inherit = true): ProtectionEntry | null {
  const target = normalizePath(path);
  if (!target) return null;
  for (const entry of entries) {
    if (entryCovers(inherit ? entry : { ...entry, shallow: true }, path)) return entry;
  }
  // System dirs are matched on their own segment, anywhere in the path.
  const segments = target.split("\\").filter(Boolean);
  for (const segment of segments) {
    if (isProtectedDirName(segment)) {
      return {
        id: `system:${segment}`,
        path: segment,
        reason: `System or tool folder (“${segment}”)`,
        createdAt: "",
        source: "system",
      };
    }
  }
  if (protectedSegment(segments.join("/"))) {
    return {
      id: `system:${segments[segments.length - 1]}`,
      path: segments[segments.length - 1],
      reason: `System or tool folder (“${segments[segments.length - 1]}”)`,
      createdAt: "",
      source: "system",
    };
  }
  return null;
}

export function isUserProtected(path: string, settings: Settings): ProtectionEntry | null {
  return findProtection(
    path,
    settings.protection.entries.filter((entry) => entry.source === "user"),
    settings.protection.inheritByDefault,
  );
}

export function protectionsFor(settings: Settings): ProtectionEntry[] {
  return settings.protection.entries;
}

/* ------------------------------------------------------------------ */
/* Labels and edits                                                    */
/* ------------------------------------------------------------------ */

/** `C:\Users\Sam\Downloads\Clients\Acme` → `Clients/Acme` (relative to the root). */
export function protectionLabel(entry: ProtectionEntry, root?: string): string {
  const path = (entry.path || "").replace(/\//g, "\\");
  if (root) {
    const base = root.replace(/\//g, "\\").replace(/\\+$/, "");
    if (path.toLowerCase().startsWith(`${base.toLowerCase()}\\`)) {
      return path.slice(base.length + 1).replace(/\\/g, "/");
    }
  }
  const parts = path.split("\\").filter(Boolean);
  return parts.slice(-2).join("/");
}

/** The sentence that appears in the plan: "Protected folder: Clients/Acme — signed off". */
export function protectionReason(entry: ProtectionEntry, root?: string): string {
  const label = protectionLabel(entry, root);
  const why = entry.reason?.trim();
  return why ? `Protected folder: ${label} — ${why}` : `Protected folder: ${label}`;
}

export function newProtection(path: string, reason?: string, shallow = false): ProtectionEntry {
  return {
    id: `prot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    path,
    reason: reason?.trim() || undefined,
    createdAt: new Date().toISOString(),
    source: "user",
    shallow: shallow || undefined,
  };
}

export function addProtection(entries: ProtectionEntry[], path: string, reason?: string, shallow = false): ProtectionEntry[] {
  const target = normalizePath(path);
  const existing = entries.find((entry) => normalizePath(entry.path) === target);
  if (existing) {
    return entries.map((entry) =>
      entry === existing ? { ...entry, reason: reason?.trim() || entry.reason, shallow: shallow || entry.shallow } : entry,
    );
  }
  return [...entries, newProtection(path, reason, shallow)];
}

export function removeProtection(entries: ProtectionEntry[], pathOrId: string): ProtectionEntry[] {
  const target = normalizePath(pathOrId);
  return entries.filter((entry) => entry.id !== pathOrId && normalizePath(entry.path) !== target);
}

/** True when removing this folder would leave it unprotected by anything at all. */
export function canUnprotect(entries: ProtectionEntry[], path: string): ProtectionEntry | null {
  return entries.find((entry) => normalizePath(entry.path) === normalizePath(path)) ?? null;
}
