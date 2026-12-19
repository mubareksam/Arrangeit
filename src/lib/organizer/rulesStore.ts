/**
 * Where the rule book lives between sessions.
 *
 * Rules are the one part of the app that keeps acting after you close the editor,
 * so they are stored the boring way — one key, JSON, validated on the way back in —
 * and a corrupt entry costs you that rule only, never the whole tab.
 */

import { sanitiseRules, type AutoRule } from "./rules";

const RULES_KEY = "arrangeit.autoRules";
const AUTO_KEY = "arrangeit.autoMode";

export interface AutoMode {
  on: boolean;
  /** Seconds between checks while the app is open. */
  every: number;
}

export const AUTO_INTERVALS: { id: number; label: string }[] = [
  { id: 30, label: "every 30 seconds" },
  { id: 60, label: "every minute" },
  { id: 300, label: "every 5 minutes" },
  { id: 900, label: "every 15 minutes" },
];

const DEFAULT_AUTO: AutoMode = { on: false, every: 60 };

export function readRules(): AutoRule[] {
  try {
    const raw = localStorage.getItem(RULES_KEY);
    if (!raw) return [];
    return sanitiseRules(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeRules(rules: AutoRule[]): void {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(rules));
  } catch {
    /* a full disk should not take the tab with it */
  }
}

export function readAutoMode(): AutoMode {
  try {
    const raw = localStorage.getItem(AUTO_KEY);
    if (!raw) return { ...DEFAULT_AUTO };
    const parsed = JSON.parse(raw) as Partial<AutoMode>;
    return {
      on: Boolean(parsed.on),
      every: AUTO_INTERVALS.some((entry) => entry.id === parsed.every) ? Number(parsed.every) : DEFAULT_AUTO.every,
    };
  } catch {
    return { ...DEFAULT_AUTO };
  }
}

export function writeAutoMode(mode: AutoMode): void {
  try {
    localStorage.setItem(AUTO_KEY, JSON.stringify(mode));
  } catch {
    /* see above */
  }
}
