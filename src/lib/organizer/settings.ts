/**
 * One place for everything the user decides about the app.
 *
 * Until 2.5 every preference lived where it was invented: habits in
 * `arrangeit.habits`, the folder strategy in its own key, thresholds baked into
 * the engine. That is fine for one setting and impossible for forty, so this
 * module owns a single versioned object:
 *
 *   localStorage["arrangeit.settings"] = { version: 1, protection, learning,
 *                                          templates, insights, empty, house }
 *
 * Reading is forgiving (`readSettings` merges over the defaults, so a field
 * added in a later release simply appears), writing is explicit, and everything
 * learned — habits, protections, templates, thresholds — can be exported as one
 * JSON file and imported on another machine. Nothing here talks to a network.
 */

import type { InsightKind } from "./types";
import type { StructureTemplate } from "./templates";
import { forgetHabits, importHabits, readHabits } from "./memory";
import { readRules, writeRules } from "./rulesStore";
import { sanitiseRules } from "./rules";

export interface ProtectionEntry {
  id: string;
  /** Absolute path, or a path pattern with `*` at the end / in a segment. */
  path: string;
  reason?: string;
  createdAt: string;
  /** `system` entries come from `protected.ts` and are never editable. */
  source: "user" | "system";
  /** Protect only this folder, not everything inside it. */
  shallow?: boolean;
}

export interface Settings {
  version: number;
  protection: {
    entries: ProtectionEntry[];
    /** True = protecting a folder protects everything under it. */
    inheritByDefault: boolean;
  };
  learning: {
    habits: boolean;
    templates: boolean;
    /** How sure a learned template must be before it is offered. */
    templateThreshold: number;
  };
  templates: StructureTemplate[];
  insights: {
    /** Kinds the user switched off. */
    disabled: InsightKind[];
    staleDays: number;
    /** "large" threshold in bytes. */
    largeBytes: number;
    emptyFolders: boolean;
    relatedFiles: boolean;
    naming: boolean;
    protectionReview: boolean;
    templateOpportunity: boolean;
    /** insight id → ISO date it comes back. */
    dismissed: Record<string, string>;
  };
  empty: {
    /** Empty folders the user asked us to stop suggesting. */
    keep: string[];
    /** Name patterns that are structure, never junk (`src`, `assets`…). */
    ignorePatterns: string[];
  };
  house: {
    /** Folders to always create, even when no file lands in them. */
    forceFolders: string[];
  };
}

export const SETTINGS_VERSION = 1;
const STORAGE_KEY = "arrangeit.settings";

/** Scaffold names a person makes on purpose, before the files arrive. */
export const DEFAULT_SCAFFOLD_NAMES = [
  "src",
  "assets",
  "docs",
  "tests",
  "test",
  "public",
  "static",
  "images",
  "fonts",
  "icons",
  "templates",
  "config",
  "scripts",
];

export function defaultSettings(): Settings {
  return {
    version: SETTINGS_VERSION,
    protection: { entries: [], inheritByDefault: true },
    learning: { habits: true, templates: true, templateThreshold: 0.7 },
    templates: [],
    insights: {
      disabled: [],
      staleDays: 90,
      largeBytes: 500 * 1024 * 1024,
      emptyFolders: true,
      relatedFiles: true,
      naming: true,
      protectionReview: true,
      templateOpportunity: true,
      dismissed: {},
    },
    empty: { keep: [], ignorePatterns: DEFAULT_SCAFFOLD_NAMES },
    house: { forceFolders: [] },
  };
}

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Merge whatever is stored over the defaults, one section at a time. */
function merge(base: Settings, stored: unknown): Settings {
  if (!isObject(stored)) return base;
  const next: Settings = { ...base };
  for (const key of Object.keys(base) as (keyof Settings)[]) {
    const value = stored[key as string];
    if (!isObject(value) || !isObject(base[key])) continue;
    (next as unknown as Record<string, unknown>)[key as string] = { ...(base[key] as object), ...value };
  }
  if (Array.isArray(stored.templates)) next.templates = stored.templates as StructureTemplate[];
  return next;
}

let cache: Settings | null = null;

export function readSettings(): Settings {
  if (cache) return cache;
  let parsed: unknown = null;
  try {
    const raw = storage()?.getItem(STORAGE_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const merged = merge(defaultSettings(), parsed);
  merged.version = SETTINGS_VERSION;
  cache = merged;
  return merged;
}

export function writeSettings(next: Settings): Settings {
  cache = { ...next, version: SETTINGS_VERSION };
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    /* storage full or blocked — the session keeps working in memory */
  }
  return cache;
}

/** A shallow section-level write: `updateSettings({ insights: { staleDays: 180 } })`. */
export function updateSettings(patch: Partial<Settings>): Settings {
  const current = readSettings();
  const next: Settings = { ...current };
  for (const key of Object.keys(patch) as (keyof Settings)[]) {
    const value = patch[key];
    if (value === undefined) continue;
    if (isObject(value) && isObject(current[key])) {
      (next as unknown as Record<string, unknown>)[key as string] = {
        ...(current[key] as object),
        ...(value as object),
      };
    } else {
      (next as unknown as Record<string, unknown>)[key as string] = value;
    }
  }
  return writeSettings(next);
}

/** Test hook: drop the cache so the next read comes from storage. */
export function clearSettingsCache(): void {
  cache = null;
}

/* ------------------------------------------------------------------ */
/* Export / import                                                     */
/* ------------------------------------------------------------------ */

export const EXPORT_FORMAT = "arrangeit.learned";

export function exportAll(settings: Settings = readSettings()): string {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: SETTINGS_VERSION,
      exportedAt: new Date().toISOString(),
      settings,
      habits: readHabits(),
      // Rules are part of what a person has decided about this app, so they travel
      // with the backup instead of being rebuilt on the next machine.
      rules: readRules(),
    },
    null,
    2,
  );
}

export interface ImportResult {
  ok: boolean;
  error?: string;
  settings?: Settings;
  /** How many rules came with the file, when it carried any. */
  rules?: number;
}

export function importAll(json: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: "That file is not JSON." };
  }
  if (!isObject(parsed) || (parsed.format !== undefined && parsed.format !== EXPORT_FORMAT)) {
    return { ok: false, error: "That is not an ArrangeIt export." };
  }
  const settings = isObject(parsed.settings) ? (parsed.settings as unknown as Settings) : null;
  if (!settings) return { ok: false, error: "The file has no settings in it." };
  const saved = writeSettings(merge(defaultSettings(), settings));
  if (isObject(parsed.habits)) importHabits(parsed.habits as Record<string, { folder: string; count: number }>);
  let rules: number | undefined;
  if (Array.isArray((parsed as { rules?: unknown }).rules)) {
    const incoming = sanitiseRules((parsed as { rules?: unknown }).rules);
    writeRules(incoming);
    rules = incoming.length;
  }
  return { ok: true, settings: saved, rules };
}

/** Forget everything learned. Protections and preferences stay unless asked. */
export function resetLearned(settings: Settings = readSettings(), dropProtections = false): Settings {
  forgetHabits();
  return writeSettings({
    ...settings,
    templates: [],
    protection: dropProtections ? { ...settings.protection, entries: [] } : settings.protection,
    insights: { ...settings.insights, dismissed: {} },
    empty: { ...settings.empty, keep: [] },
  });
}
