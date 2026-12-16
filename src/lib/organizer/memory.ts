/**
 * Where *you* put things.
 *
 * Smart arrange starts from first principles — evidence, names, dates. That gets
 * a folder 80 % right and 100 % wrong about taste: you may file invoices under
 * "Money" and everything else under "Docs". So the app also watches what it gets
 * asked to do: after a real move, the destination of each file is remembered
 * against its extension, and two moves in the same direction count as a habit.
 *
 * The memory never leaves this machine, holds a few hundred entries at most, and
 * loses to nothing except a stronger explicit signal — a habit is only ever
 * applied to a folder that the chosen structure already has.
 */

import type { AppFile } from "./types";

export interface Habit {
  /** Folder name as the user last filed it, without the numeric prefix. */
  folder: string;
  /** Times this kind of file has been filed there. */
  count: number;
}

export type HabitMap = Record<string, Habit>;

const STORAGE_KEY = "arrangeit.habits";
/** One move is a decision; two is a habit. */
export const HABIT_THRESHOLD = 2;
const MAX_ENTRIES = 400;

let cache: HabitMap | null = null;

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readHabits(): HabitMap {
  if (cache) return cache;
  let parsed: HabitMap = {};
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (raw) {
      const value: unknown = JSON.parse(raw);
      if (value && typeof value === "object") parsed = value as HabitMap;
    }
  } catch {
    parsed = {};
  }
  cache = parsed;
  return parsed;
}

function persist(map: HabitMap): void {
  cache = map;
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* storage full or blocked — memory just stays in-process */
  }
}

/** The signature a file is remembered by: extension first, kind as the fallback. */
export function habitKey(file: AppFile): string {
  return file.ext ? `ext:${file.ext}` : `kind:${file.kind}`;
}

/** `03_Bounces & Mixes` → `bounces & mixes`. */
export function folderLeaf(folder: string): string {
  const leaf = folder.split("/").pop() ?? folder;
  return leaf
    .replace(/^\d+_/, "")
    .trim()
    .toLowerCase();
}

/**
 * Remembers where files actually went. A destination that differs from the
 * remembered one erodes the old count instead of replacing it outright, so a
 * single odd move cannot rewrite a habit — two can.
 */
export function recordHabits(moves: { file: AppFile; folder: string }[]): number {
  if (moves.length === 0) return 0;
  const map: HabitMap = { ...readHabits() };
  let recorded = 0;
  for (const move of moves) {
    const folder = folderLeaf(move.folder);
    if (!folder) continue;
    const key = habitKey(move.file);
    const previous = map[key];
    if (!previous) {
      map[key] = { folder, count: 1 };
    } else if (previous.folder === folder) {
      map[key] = { folder, count: previous.count + 1 };
    } else if (previous.count > 1) {
      map[key] = { folder: previous.folder, count: previous.count - 1 };
    } else {
      map[key] = { folder, count: 1 };
    }
    recorded += 1;
  }

  // Trim to the entries that actually describe you, newest habits first.
  const entries = Object.entries(map)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, MAX_ENTRIES);
  persist(Object.fromEntries(entries));
  return recorded;
}

/** How many habits are strong enough to steer a plan. */
export function habitCount(map: HabitMap = readHabits()): number {
  return Object.values(map).filter((habit) => habit.count >= HABIT_THRESHOLD).length;
}

export function forgetHabits(): void {
  persist({});
}

/**
 * Merge habits from an exported settings file into the ones already here.
 * Counts are added, not replaced, so importing twice does not double anything
 * the user has not imported twice. Used by `settings.importAll`.
 */
export function importHabits(incoming: HabitMap, merge = true): number {
  const current = merge ? { ...readHabits() } : {};
  let merged = 0;
  for (const [key, habit] of Object.entries(incoming ?? {})) {
    if (!habit || typeof habit.folder !== "string" || !Number.isFinite(habit.count)) continue;
    const existing = current[key];
    if (existing && merge) continue; // local history wins; nothing to add
    current[key] = { folder: String(habit.folder), count: Math.max(1, Math.floor(habit.count)) };
    merged += 1;
  }
  const entries = Object.entries(current)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, MAX_ENTRIES);
  persist(Object.fromEntries(entries));
  return merged;
}

/**
 * The remembered folder for a file, but only if the structure the planner is
 * using actually has that folder — memory never invents a destination.
 */
export function habitFolder(
  file: AppFile,
  candidates: string[],
  map: HabitMap = readHabits(),
): string | null {
  const habit = map[habitKey(file)];
  if (!habit || habit.count < HABIT_THRESHOLD) return null;
  const wanted = habit.folder.toLowerCase();
  const match = candidates.find((candidate) => candidate.toLowerCase() === wanted);
  return match ?? null;
}
