/**
 * What survives a restart.
 *
 * Everything in ArrangeIt used to live in React state, which meant closing the
 * window closed the History with it: ten minutes of arranging, then an accidental
 * close, and there was nothing left to undo. This module keeps three small
 * records in storage — the last actions, a journal entry for a run that may not
 * have finished, and the folders the user has been working in.
 *
 * Two rules, both learned from the way file tools fail:
 *
 *   1. **Never offer an undo that cannot work.** A persisted action is checked
 *      against the disk before History shows it as possible. If the files have
 *      moved since, the entry stays as a record but says so.
 *   2. **Never trust what is written.** Storage is user-editable and may hold a
 *      half-written record from a crash, so everything read is validated and
 *      anything unrecognisable is dropped.
 */

import type { UndoRecord } from "./types";

const HISTORY_KEY = "arrangeit.history.v1";
const JOURNAL_KEY = "arrangeit.journal.v1";
const RECENT_KEY = "arrangeit.recent.v1";
const EXCLUDE_KEY = "arrangeit.excluded.v1";

/** How much History a restart keeps. More than anyone scrolls, less than a mess. */
export const HISTORY_LIMIT = 50;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

/** Only the fields History actually draws, so a stray object cannot get through. */
function validRecord(value: unknown): UndoRecord | null {
  if (!isObject(value)) return null;
  if (typeof value.id !== "string" || typeof value.label !== "string") return null;
  const ops = Array.isArray(value.ops)
    ? value.ops
        .filter((op): op is { from: string; to: string } => isObject(op) && typeof op.from === "string" && typeof op.to === "string")
        .map((op) => ({ from: op.from, to: op.to }))
    : [];
  return {
    id: value.id,
    kind: (typeof value.kind === "string" ? value.kind : "arrange") as UndoRecord["kind"],
    label: value.label,
    entries: strings(value.entries),
    ops,
    at: typeof value.at === "string" ? value.at : undefined,
    reversible: typeof value.reversible === "boolean" ? value.reversible : undefined,
    note: typeof value.note === "string" ? value.note : undefined,
    undone: value.undone === true,
  };
}

export function readHistory(): UndoRecord[] {
  try {
    const raw = storage()?.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(validRecord).filter((record): record is UndoRecord => record !== null).slice(-HISTORY_LIMIT);
  } catch {
    return [];
  }
}

/** Writes the newest `HISTORY_LIMIT` actions; undo flags ride along. */
export function writeHistory(records: UndoRecord[]): void {
  try {
    storage()?.setItem(HISTORY_KEY, JSON.stringify(records.slice(-HISTORY_LIMIT)));
  } catch {
    /* storage full or blocked: History still works for this session */
  }
}

/**
 * Marks persisted actions whose files are no longer where the action left them.
 *
 * `exists` is the only I/O — the caller decides how to answer it (the desktop app
 * asks the disk, the browser demo asks its own fake disk). An action is offered
 * only when every destination still exists.
 */
export function verifyHistory(records: UndoRecord[], exists: (path: string) => boolean): UndoRecord[] {
  return records.map((record) => {
    if (record.undone) return record;
    const destinations = (record.ops ?? []).map((op) => op.to);
    if (destinations.length === 0) return record;
    const intact = destinations.every((path) => exists(path));
    if (intact) {
      // A previously blocked action may be offered again if the files came back.
      return record.reversible === false && record.note?.startsWith("These files have moved")
        ? { ...record, reversible: undefined, note: undefined }
        : record;
    }
    return {
      ...record,
      reversible: false,
      note: "These files have moved since — Ctrl+Z cannot put them back automatically.",
    };
  });
}

/* ------------------------------------------------------------------ */
/* Journal                                                             */
/* ------------------------------------------------------------------ */

export interface JournalEntry {
  id: string;
  kind: string;
  label: string;
  /** When the run started. */
  at: string;
  /** Paths the run was about to touch. */
  paths: string[];
  /** What it was going to do, in the user's words. */
  detail?: string;
}

/**
 * Written *before* a run touches the disk and removed once it is known to have
 * finished. A journal entry found at startup therefore means the app died (or was
 * killed) mid-run — the one case where the file list on screen and the disk can
 * disagree without anyone being told.
 */
export function beginJournal(entry: Omit<JournalEntry, "at">): void {
  try {
    storage()?.setItem(JOURNAL_KEY, JSON.stringify({ ...entry, at: new Date().toISOString() }));
  } catch {
    /* no journal is better than a crash */
  }
}

export function closeJournal(id?: string): void {
  try {
    if (id) {
      const current = readJournal();
      if (current && current.id !== id) return;
    }
    storage()?.removeItem(JOURNAL_KEY);
  } catch {
    /* ignore */
  }
}

export function readJournal(): JournalEntry | null {
  try {
    const raw = storage()?.getItem(JOURNAL_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || typeof parsed.id !== "string" || typeof parsed.label !== "string") return null;
    return {
      id: parsed.id,
      kind: typeof parsed.kind === "string" ? parsed.kind : "arrange",
      label: parsed.label,
      at: typeof parsed.at === "string" ? parsed.at : new Date().toISOString(),
      paths: strings(parsed.paths),
      detail: typeof parsed.detail === "string" ? parsed.detail : undefined,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Recent folders and exclusions                                       */
/* ------------------------------------------------------------------ */

export const RECENT_LIMIT = 8;

export function readRecentFolders(): string[] {
  try {
    const raw = storage()?.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return strings(parsed).slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** Moves a folder to the front of the recent list and returns the new list. */
export function noteRecentFolder(path: string): string[] {
  if (!path) return readRecentFolders();
  const current = readRecentFolders().filter((entry) => entry.toLowerCase() !== path.toLowerCase());
  const next = [path, ...current].slice(0, RECENT_LIMIT);
  try {
    storage()?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function forgetRecentFolder(path: string): string[] {
  const next = readRecentFolders().filter((entry) => entry.toLowerCase() !== path.toLowerCase());
  try {
    storage()?.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function readExcludedFolders(): string[] {
  try {
    const raw = storage()?.getItem(EXCLUDE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return strings(parsed);
  } catch {
    return [];
  }
}

export function writeExcludedFolders(paths: string[]): string[] {
  const unique: string[] = [];
  for (const path of paths) {
    const clean = path.trim();
    if (!clean) continue;
    if (unique.some((entry) => entry.toLowerCase() === clean.toLowerCase())) continue;
    unique.push(clean);
  }
  try {
    storage()?.setItem(EXCLUDE_KEY, JSON.stringify(unique));
  } catch {
    /* ignore */
  }
  return unique;
}

const normalized = (path: string): string => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

/**
 * True when `path` is inside one of the excluded folders. Used by the planner
 * only — the file list still shows everything, because a hidden file is a lie.
 */
export function isExcluded(path: string, excluded: string[]): boolean {
  if (excluded.length === 0) return false;
  const target = normalized(path);
  return excluded.some((folder) => {
    const base = normalized(folder);
    return base.length > 0 && (target === base || target.startsWith(`${base}\\`));
  });
}
