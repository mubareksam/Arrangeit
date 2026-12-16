/**
 * Naming inconsistencies — the small habits that make a folder hard to scan.
 *
 * Nobody renames `IMG_0001.jpg` to `2024-05-01 beach.jpg` by hand for 400
 * files. But the *inconsistency* is visible and cheap to describe:
 *
 *   dates      2024-05-01 … / 01-05-2024 … / 20240501 …   (three conventions)
 *   separators my_file.pdf / my-file.pdf / my file.pdf     (two conventions)
 *
 * The detector is frequency-based, the way the user asked: it counts what is
 * actually there and only complains when two conventions are both common enough
 * to be deliberate. A handful of odd names is not an insight.
 *
 * Pure: names and ids only.
 */

import type { AppFile } from "./types";

export interface NamingIssue {
  id: string;
  /** `dates`, `separators`, `casing`. */
  kind: "dates" | "separators" | "casing";
  title: string;
  detail: string;
  /** Display strings for the conventions found, most common first. */
  formats: string[];
  files: string[];
}

const MIN_PER_FORMAT = 4;

const DATE_PATTERNS: { label: string; re: RegExp }[] = [
  { label: "2024-05-01", re: /^\d{4}[-_.]\d{1,2}[-_.]\d{1,2}(?!\d)/ },
  { label: "01-05-2024", re: /^\d{1,2}[-_.]\d{1,2}[-_.]\d{4}/ },
  { label: "20240501", re: /^\d{8}(?!\d)/ },
  { label: "01 May 2024", re: /^\d{1,2}[\s_-](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_-]+\d{2,4}/i },
  { label: "May 2024", re: /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s_-]+\d{4}/i },
];

const stemOf = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
};

/** Which convention a name uses, or null. */
export function dateConvention(name: string): string | null {
  const stem = stemOf(name);
  return DATE_PATTERNS.find((pattern) => pattern.re.test(stem))?.label ?? null;
}

/** `my-invoice_2 draft` → `dash`, `underscore`, `space`, or `none`. */
function separatorConvention(stem: string): string | null {
  const dashes = (stem.match(/-/g) ?? []).length;
  const underscores = (stem.match(/_/g) ?? []).length;
  const spaces = (stem.match(/ /g) ?? []).length;
  const best = Math.max(dashes, underscores, spaces);
  if (best === 0) return null;
  if (best === underscores) return "underscore";
  if (best === spaces) return "space";
  return "dash";
}

const SEPARATOR_LABEL: Record<string, string> = {
  underscore: "my_file.pdf",
  dash: "my-file.pdf",
  space: "my file.pdf",
};

export function detectNamingIssues(files: AppFile[]): NamingIssue[] {
  const issues: NamingIssue[] = [];

  /* ---- dates ------------------------------------------------------ */

  const byDate = new Map<string, AppFile[]>();
  for (const file of files) {
    const convention = dateConvention(file.name);
    if (!convention) continue;
    const list = byDate.get(convention) ?? [];
    list.push(file);
    byDate.set(convention, list);
  }
  const dateFormats = [...byDate.entries()].filter(([, list]) => list.length >= MIN_PER_FORMAT).sort((a, b) => b[1].length - a[1].length);
  if (dateFormats.length >= 2) {
    issues.push({
      id: "naming-dates",
      kind: "dates",
      title: `Dates are written ${dateFormats.length} different ways`,
      detail: `${dateFormats.map(([label, list]) => `${label} (${list.length})`).join(", ")} — sorting by name interleaves them.`,
      formats: dateFormats.map(([label]) => label),
      files: dateFormats.flatMap(([, list]) => list.map((file) => file.id)),
    });
  }

  /* ---- separators -------------------------------------------------- */

  const bySeparator = new Map<string, AppFile[]>();
  for (const file of files) {
    const convention = separatorConvention(stemOf(file.name));
    if (!convention) continue;
    const list = bySeparator.get(convention) ?? [];
    list.push(file);
    bySeparator.set(convention, list);
  }
  const separators = [...bySeparator.entries()].filter(([, list]) => list.length >= MIN_PER_FORMAT).sort((a, b) => b[1].length - a[1].length);
  if (separators.length >= 2) {
    issues.push({
      id: "naming-separators",
      kind: "separators",
      title: `Names use ${separators.length} separators`,
      detail: `${separators.map(([key, list]) => `${SEPARATOR_LABEL[key] ?? key} (${list.length})`).join(", ")}. Picking one makes search predictable.`,
      formats: separators.map(([key]) => SEPARATOR_LABEL[key] ?? key),
      files: separators.flatMap(([, list]) => list.map((file) => file.id)),
    });
  }

  /* ---- casing ------------------------------------------------------ */

  const casing = (name: string): string | null => {
    const stem = stemOf(name);
    const letters = stem.replace(/[^a-zA-Z]/g, "");
    if (letters.length < 4) return null;
    if (letters === letters.toLowerCase()) return "alllower";
    if (letters === letters.toUpperCase()) return "ALLUPPER";
    if (/^[A-Z][a-z]/.test(stem)) return "Title";
    return null;
  };

  const byCase = new Map<string, AppFile[]>();
  for (const file of files) {
    const style = casing(file.name);
    if (!style) continue;
    const list = byCase.get(style) ?? [];
    list.push(file);
    byCase.set(style, list);
  }
  const cases = [...byCase.entries()].filter(([, list]) => list.length >= 15).sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  if (cases.length >= 2) {
    issues.push({
      id: "naming-casing",
      kind: "casing",
      title: `Names mix ${cases.length} capitalisation styles`,
      detail: `${cases.map(([key, list]) => `${key} (${list.length})`).join(", ")}. Windows sorts capitals first, so the list looks shuffled.`,
      formats: cases.map(([key]) => key),
      files: cases.flatMap(([, list]) => list.map((file) => file.id)),
    });
  }

  return issues.slice(0, 2);
}
