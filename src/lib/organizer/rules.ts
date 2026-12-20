/**
 * Rules — "when a file that looks like this appears, put it there".
 *
 * The shape is the one Hazel, File Juggler and File Arbor all converged on,
 * because it is the shape the job has: conditions describe a file, an action
 * says where it goes, rules are ordered, and the first match wins.
 *
 * What ArrangeIt adds is what those tools make you work around: every rule shows
 * exactly which files match *before* it runs, a run is one undoable action, and a
 * rule can be left in preview until you trust it.
 *
 * Pure. No disk access, no clock of its own — `now` is passed in, so a rule can be
 * evaluated against a scan and against a preview with the same answer.
 */

import type { AppFile, ArrangeItem, FileKind, UndoRecord } from "./types";

export type RuleField = "ext" | "kind" | "name" | "path" | "size" | "age";

export type RuleOp =
  | "is"
  | "isNot"
  | "contains"
  | "startsWith"
  | "endsWith"
  | "matches"
  | "greaterThan"
  | "lessThan"
  | "olderThan"
  | "newerThan";

export interface RuleCondition {
  id: string;
  field: RuleField;
  op: RuleOp;
  value: string;
}

export type RuleAction = { type: "move"; folder: string } | { type: "recycle" };

export interface AutoRule {
  id: string;
  name: string;
  enabled: boolean;
  /** Folders this rule watches. Absolute paths. */
  watch: string[];
  /** Also look inside the subfolders of each watched folder. */
  subfolders: boolean;
  match: "all" | "any";
  conditions: RuleCondition[];
  action: RuleAction;
  /** New name for the file, without its extension. Empty keeps the name. */
  rename?: string;
  /** What to do when the destination already holds a file with that name. */
  onConflict: "rename" | "skip";
  /** ISO timestamps, written by the app. */
  createdAt?: string;
  lastRun?: string;
  /** Files this rule has filed so far. */
  filed?: number;
}

export const FIELD_LABEL: Record<RuleField, string> = {
  ext: "Extension",
  kind: "Kind",
  name: "Name",
  path: "Path",
  size: "Size",
  age: "Age",
};

export const OPS_BY_FIELD: Record<RuleField, RuleOp[]> = {
  ext: ["is", "isNot"],
  kind: ["is", "isNot"],
  name: ["contains", "startsWith", "endsWith", "matches", "is", "isNot"],
  path: ["contains", "startsWith", "endsWith", "matches"],
  size: ["greaterThan", "lessThan"],
  age: ["olderThan", "newerThan"],
};

export const OP_LABEL: Record<RuleOp, string> = {
  is: "is",
  isNot: "is not",
  contains: "contains",
  startsWith: "starts with",
  endsWith: "ends with",
  matches: "matches (regex)",
  greaterThan: "is more than",
  lessThan: "is less than",
  olderThan: "is older than",
  newerThan: "is newer than",
};

export const KINDS: FileKind[] = ["image", "video", "audio", "document", "archive", "code", "other"];

const KIND_LABEL: Record<FileKind, string> = {
  image: "Image",
  video: "Video",
  audio: "Audio",
  document: "Document",
  archive: "Archive",
  code: "Code",
  other: "Other",
};

const list = (value: string): string[] =>
  value
    .split(/[,;\s]+/)
    .map((entry) => entry.trim().replace(/^\./, "").toLowerCase())
    .filter(Boolean);

/** `10MB`, `2 GB`, `900k`, `1048576` → bytes. Unknown units read as bytes. */
export function parseSize(value: string): number {
  const match = value.trim().toLowerCase().match(/^([\d.]+)\s*(b|kb|k|mb|m|gb|g|tb|t)?$/);
  if (!match) return Number.NaN;
  const amount = Number(match[1]);
  const unit = match[2] ?? "b";
  const scale: Record<string, number> = {
    b: 1,
    k: 1024,
    kb: 1024,
    m: 1024 ** 2,
    mb: 1024 ** 2,
    g: 1024 ** 3,
    gb: 1024 ** 3,
    t: 1024 ** 4,
    tb: 1024 ** 4,
  };
  return Number.isFinite(amount) ? amount * (scale[unit] ?? 1) : Number.NaN;
}

/** `30d`, `12h`, `2w`, `6m`, `1y` → milliseconds. A bare number means days. */
export function parseAge(value: string): number {
  const match = value.trim().toLowerCase().match(/^([\d.]+)\s*(m|h|d|w|mo|y)?$/);
  if (!match) return Number.NaN;
  const amount = Number(match[1]);
  const unit = match[2] ?? "d";
  const day = 86_400_000;
  const scale: Record<string, number> = { m: 60_000, h: 3_600_000, d: day, w: 7 * day, mo: 30 * day, y: 365 * day };
  return Number.isFinite(amount) ? amount * (scale[unit] ?? day) : Number.NaN;
}

/** A regex a person typed should never take the whole app down. */
export function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, "i");
  } catch {
    return null;
  }
}

const fileName = (file: AppFile): string => file.name.replace(/\.[^.]+$/, "");

export function matchCondition(file: AppFile, condition: RuleCondition, now = Date.now()): boolean {
  const value = condition.value.trim();
  if (!value) return true; // an empty condition is not a filter

  switch (condition.field) {
    case "ext": {
      const wanted = list(value);
      if (wanted.length === 0) return true;
      const has = wanted.includes(file.ext.toLowerCase());
      return condition.op === "isNot" ? !has : has;
    }
    case "kind": {
      const kinds = list(value) as FileKind[];
      const has = kinds.includes(file.kind);
      return condition.op === "isNot" ? !has : has;
    }
    case "name":
    case "path": {
      const haystack = (condition.field === "name" ? file.name : file.path).toLowerCase();
      const needle = value.toLowerCase();
      switch (condition.op) {
        case "contains":
          return haystack.includes(needle);
        case "startsWith":
          return haystack.startsWith(needle);
        case "endsWith":
          return haystack.endsWith(needle);
        case "matches": {
          const regex = safeRegex(value);
          return regex ? regex.test(condition.field === "name" ? file.name : file.path) : false;
        }
        case "is":
          return haystack === needle;
        case "isNot":
          return haystack !== needle;
        default:
          return true;
      }
    }
    case "size": {
      const bytes = parseSize(value);
      if (!Number.isFinite(bytes)) return false;
      return condition.op === "greaterThan" ? file.size > bytes : file.size < bytes;
    }
    case "age": {
      const span = parseAge(value);
      if (!Number.isFinite(span)) return false;
      const modified = Date.parse(file.modified);
      if (!Number.isFinite(modified)) return false;
      const age = now - modified;
      return condition.op === "olderThan" ? age > span : age < span;
    }
    default:
      return true;
  }
}

export function matchesRule(file: AppFile, rule: AutoRule, now = Date.now()): boolean {
  if (rule.conditions.length === 0) return true; // "everything that lands here"
  if (rule.match === "any") return rule.conditions.some((condition) => matchCondition(file, condition, now));
  return rule.conditions.every((condition) => matchCondition(file, condition, now));
}

const pad = (value: number): string => String(value).padStart(2, "0");

/**
 * The variable names a destination may use. Keeping the list short is deliberate:
 * every token here is one a person can reason about from the file in front of them.
 */
export const TOKENS: { token: string; label: string; example: string }[] = [
  { token: "{year}", label: "Year modified", example: "2026" },
  { token: "{month}", label: "Month modified", example: "07" },
  { token: "{date}", label: "Date modified", example: "2026-07-27" },
  { token: "{kind}", label: "Kind", example: "Images" },
  { token: "{ext}", label: "Extension", example: "PDF" },
  { token: "{name}", label: "Name without extension", example: "invoice" },
  { token: "{parent}", label: "Folder it came from", example: "Downloads" },
];

const KIND_FOLDER: Record<FileKind, string> = {
  image: "Images",
  video: "Videos",
  audio: "Audio",
  document: "Documents",
  archive: "Archives",
  code: "Code",
  other: "Other",
};

/** `Documents/{year}/{kind}` + a July 2026 photo → `Documents/2026/Images`. */
export function expandTokens(pattern: string, file: AppFile, now = Date.now()): string {
  const modified = new Date(Number.isFinite(Date.parse(file.modified)) ? Date.parse(file.modified) : now);
  const parent = file.path.replace(/\\/g, "/").split("/").slice(-2, -1)[0] ?? "";
  const replaced = pattern
    .replace(/\{year\}/gi, String(modified.getFullYear()))
    .replace(/\{month\}/gi, pad(modified.getMonth() + 1))
    .replace(/\{date\}/gi, `${modified.getFullYear()}-${pad(modified.getMonth() + 1)}-${pad(modified.getDate())}`)
    .replace(/\{kind\}/gi, KIND_FOLDER[file.kind] ?? "Other")
    .replace(/\{ext\}/gi, file.ext.toUpperCase())
    .replace(/\{name\}/gi, fileName(file))
    .replace(/\{parent\}/gi, parent);
  return replaced
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/^\/+|\/+$/g, "");
}

/**
 * Whether a file is inside a rule's watched folders at all.
 *
 * Without this, a rule watching Downloads would happily claim a file from a scan
 * of Documents just because the extension matched. A rule with no folder listed is
 * unscoped — the editor asks for one, but a half-written rule must not explode.
 */
export function inScope(rule: AutoRule, file: AppFile): boolean {
  if (rule.watch.length === 0) return true;
  const parent = normalise(file.path).split("\\").slice(0, -1).join("\\").toLowerCase();
  return rule.watch.some((watch) => {
    const root = normalise(watch).toLowerCase();
    return rule.subfolders ? parent === root || parent.startsWith(`${root}\\`) : parent === root;
  });
}

/**
 * The variables a rule can put in a file *name*.
 *
 * Hazel's rename tokens, with the same restraint: every one of them is something a
 * person can see on the file. The extension is never part of the pattern — it stays
 * what it was, so a rename cannot turn a PDF into a picture.
 */
export const NAME_TOKENS: { token: string; label: string; example: string }[] = [
  { token: "{name}", label: "Its name now", example: "invoice_scan" },
  { token: "{date}", label: "Date modified", example: "2026-07-27" },
  { token: "{year}", label: "Year modified", example: "2026" },
  { token: "{month}", label: "Month modified", example: "07" },
  { token: "{day}", label: "Day modified", example: "27" },
  { token: "{kind}", label: "Kind", example: "Image" },
  { token: "{parent}", label: "Folder it came from", example: "Downloads" },
  { token: "{counter}", label: "Position in this run", example: "3" },
];

const KIND_NAME: Record<FileKind, string> = {
  image: "Image",
  video: "Video",
  audio: "Audio",
  document: "Document",
  archive: "Archive",
  code: "Code",
  other: "File",
};

/** What Windows will not let a file be called, removed rather than replaced. */
export function sanitiseName(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/, "")
    .trim();
}

/**
 * A rule's name pattern for one file: `{date} {name}` → `2026-07-27 invoice_scan`.
 * The extension is added back by the caller, so it always stays the file's own.
 */
export function expandName(pattern: string, file: AppFile, now = Date.now(), counter = 1): string {
  if (!pattern.trim()) return file.name;
  const modified = new Date(Number.isFinite(Date.parse(file.modified)) ? Date.parse(file.modified) : now);
  const parent = file.path.replace(/\\/g, "/").split("/").slice(-2, -1)[0] ?? "";
  const replaced = pattern
    .replace(/\{name\}/gi, file.name.replace(/\.[^.]+$/, ""))
    .replace(/\{date\}/gi, `${modified.getFullYear()}-${pad(modified.getMonth() + 1)}-${pad(modified.getDate())}`)
    .replace(/\{year\}/gi, String(modified.getFullYear()))
    .replace(/\{month\}/gi, pad(modified.getMonth() + 1))
    .replace(/\{day\}/gi, pad(modified.getDate()))
    .replace(/\{kind\}/gi, KIND_NAME[file.kind] ?? "File")
    .replace(/\{parent\}/gi, parent)
    .replace(/\{counter\}/gi, String(counter));
  const base = sanitiseName(replaced);
  if (!base) return file.name;
  return file.ext ? `${base}.${file.ext}` : base;
}

export interface RuleMatch {
  file: AppFile;
  rule: AutoRule;
  /** Destination folder relative to the watched root, or absolute when the rule says so. */
  folder: string;
  /** Full destination folder, absolute. */
  destination: string;
  /** Full destination file path. */
  targetPath: string;
  /** The name the file will have, when the rule renames it. */
  nextName?: string;
}

const normalise = (path: string): string => path.replace(/\//g, "\\").replace(/\\+$/, "");

/** The folder a monitored file sits in — the base a relative destination hangs from. */
function baseOf(rule: AutoRule, file: AppFile): string {
  const parent = normalise(file.path).split("\\").slice(0, -1).join("\\");
  const watches = rule.watch.map(normalise).sort((a, b) => b.length - a.length);
  const owner = watches.find((watch) => parent.toLowerCase() === watch.toLowerCase() || parent.toLowerCase().startsWith(`${watch.toLowerCase()}\\`));
  return owner ?? parent;
}

const isAbsolute = (path: string): boolean => /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\");

/**
 * What a rule would do to one file.
 *
 * A destination that starts with a drive (`D:\Archive`) is used as written; a
 * relative one (`Papers/{year}`) hangs from the folder the file was found in — so
 * a rule that says "PDFs → Papers" means "Papers, here", which is what people
 * mean when they write it.
 */
export function planRuleFile(rule: AutoRule, file: AppFile, now = Date.now(), counter = 1): RuleMatch | null {
  if (rule.action.type === "recycle") {
    return {
      file,
      rule,
      folder: "",
      destination: "",
      targetPath: "",
      nextName: rule.rename ? expandName(rule.rename, file, now, counter) : undefined,
    };
  }
  const expanded = expandTokens(rule.action.folder, file, now);
  if (!expanded) return null;
  const destination = isAbsolute(expanded) ? normalise(expanded) : `${baseOf(rule, file)}\\${normalise(expanded)}`;
  // A file already in the folder this rule files into is not a match: re-filing it
  // would at best be a no-op and at worst — with `{name}` in the pattern — rename it
  // a little further on every single run.
  const parent = normalise(file.path).split("\\").slice(0, -1).join("\\");
  if (parent.toLowerCase() === destination.toLowerCase()) return null;
  const nextName = rule.rename ? expandName(rule.rename, file, now, counter) : undefined;
  return {
    file,
    rule,
    folder: expanded,
    destination,
    targetPath: `${destination}\\${nextName ?? file.name}`,
    nextName,
  };
}

/** Every file the rule matches right now, in a stable order. */
export function planRule(rule: AutoRule, files: AppFile[], now = Date.now()): RuleMatch[] {
  if (!rule.enabled) return [];
  const out: RuleMatch[] = [];
  for (const file of files) {
    if (!inScope(rule, file)) continue;
    if (!matchesRule(file, rule, now)) continue;
    const match = planRuleFile(rule, file, now, out.length + 1);
    if (!match) continue;
    // A file already sitting where the rule wants it is not a match: a rule must
    // never "file" something onto itself.
    if (match.targetPath && match.targetPath.toLowerCase() === normalise(file.path).toLowerCase()) continue;
    out.push(match);
  }
  return out.sort((a, b) => a.file.path.localeCompare(b.file.path, undefined, { numeric: true }));
}

export interface RuleEvaluation {
  matches: RuleMatch[];
  /** Files no enabled rule claimed. */
  unmatched: number;
  /** Rules that matched at least one file, in run order. */
  used: { rule: AutoRule; count: number }[];
}

/**
 * The whole rule book against a set of files. First matching rule wins, in the
 * order the rules are listed — the same promise Hazel and File Arbor make, and the
 * only ordering people can predict.
 */
export function evaluateRules(rules: AutoRule[], files: AppFile[], now = Date.now()): RuleEvaluation {
  const active = rules.filter((rule) => rule.enabled);
  const claimed = new Set<string>();
  const matches: RuleMatch[] = [];
  const tally = new Map<string, number>();
  const order: AutoRule[] = [];

  for (const rule of active) {
    for (const file of files) {
      if (claimed.has(file.id)) continue;
      if (!inScope(rule, file)) continue;
      if (!matchesRule(file, rule, now)) continue;
      const match = planRuleFile(rule, file, now, (tally.get(rule.id) ?? 0) + 1);
      if (!match) continue;
      if (match.targetPath && match.targetPath.toLowerCase() === normalise(file.path).toLowerCase()) continue;
      claimed.add(file.id);
      matches.push(match);
      if (!tally.has(rule.id)) {
        tally.set(rule.id, 0);
        order.push(rule);
      }
      tally.set(rule.id, (tally.get(rule.id) ?? 0) + 1);
    }
  }

  return {
    matches: matches.sort((a, b) => a.file.path.localeCompare(b.file.path, undefined, { numeric: true })),
    unmatched: files.length - claimed.size,
    used: order.map((rule) => ({ rule, count: tally.get(rule.id) ?? 0 })),
  };
}

/**
 * Keeps the names a single run wants distinct.
 *
 * `{date}` on three scans of the same day is a real pattern, so collisions are
 * expected rather than exceptional: the second one becomes "name (2)". Anything
 * still clashing with the disk is dealt with by the caller, which can see it.
 */
export function uniquifyNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf(".");
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    let counter = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${base} (${counter})${ext}`;
      counter += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/* ------------------------------------------------------------------ */
/* Turning matches into the calls the engine already takes             */
/* ------------------------------------------------------------------ */

/**
 * `executeArrange` files everything under one root: each item's `targetFolder` is
 * folded onto it, sanitised, and refused if it escapes. So a match becomes a job by
 * finding the deepest folder the source and destination share — the watched folder
 * for a relative destination, the drive for an absolute one — and expressing the
 * destination relative to that.
 */
export function commonAncestor(a: string, b: string): string {
  const left = normalise(a).split("\\").filter(Boolean);
  const right = normalise(b).split("\\").filter(Boolean);
  const shared: string[] = [];
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index].toLowerCase() !== right[index].toLowerCase()) break;
    shared.push(left[index]);
  }
  if (shared.length === 0) return "";
  const joined = shared.join("\\");
  return shared.length === 1 ? `${joined}\\` : joined;
}

export interface RuleJob {
  root: string;
  targetFolder: string;
  conflict: "rename" | "skip";
  /** Name pattern for this job's files, once with `{counter}` filled in per file. */
  renames: Map<string, string>;
  items: ArrangeItem[];
  /** What the job is for, shown in History. */
  label: string;
}

export interface RuleBatch {
  jobs: RuleJob[];
  /** Matches whose action is the Recycle Bin. */
  recycled: RuleMatch[];
  /** Matches that cannot be carried out, with the reason. */
  refused: { match: RuleMatch; reason: string }[];
}

/**
 * Matches → jobs, grouped so that one root/conflict combination is one call and one
 * undo. Nothing is executed here; the caller decides dry run and conflict checks.
 */
export function groupRuleMatches(matches: RuleMatch[]): RuleBatch {
  const jobs = new Map<string, RuleJob>();
  const recycled: RuleMatch[] = [];
  const refused: { match: RuleMatch; reason: string }[] = [];

  for (const match of matches) {
    if (match.rule.action.type === "recycle") {
      recycled.push(match);
      continue;
    }
    const sourceDir = normalise(match.file.path).split("\\").slice(0, -1).join("\\");
    let root = commonAncestor(sourceDir, match.destination);
    let targetFolder = match.destination;
    if (root) {
      // `C:\\` keeps its slash: a bare `C:` is a drive-relative path, not the drive.
      targetFolder = normalise(match.destination).slice(normalise(root).length).replace(/^\\+/, "");
    }
    if (!root || !targetFolder) {
      refused.push({
        match,
        reason: `${match.rule.name} points at ${match.destination}, which is on another drive — ArrangeIt files within one drive at a time.`,
      });
      continue;
    }
    const key = `${root.toLowerCase()}\u0000${targetFolder.toLowerCase()}\u0000${match.rule.onConflict}\u0000${match.rule.rename ? "r" : "k"}`;
    const item: ArrangeItem = { file: match.file, targetFolder, targetPath: match.targetPath, status: "ok" };
    const job = jobs.get(key);
    if (job) {
      job.items.push(item);
      if (match.nextName) job.renames.set(match.file.path.toLowerCase(), match.nextName);
      continue;
    }
    jobs.set(key, {
      root,
      targetFolder,
      conflict: match.rule.onConflict,
      label: match.rule.name,
      renames: new Map(match.nextName ? [[match.file.path.toLowerCase(), match.nextName]] : []),
      items: [item],
    });
  }

  return { jobs: [...jobs.values()], recycled, refused };
}

/* ------------------------------------------------------------------ */
/* Rules learned from what you already do by hand                      */
/* ------------------------------------------------------------------ */

export interface RuleSuggestion {
  id: string;
  /** The extensions that keep ending up together. */
  exts: string[];
  /** Absolute destination folder. */
  destination: string;
  /** What the rule would carry as its destination (relative inside the root). */
  folder: string;
  /** How many files went there by hand. */
  count: number;
  /** Ready to add — the same shape the editor produces. */
  rule: AutoRule;
}

/** A habit is worth a rule at three: one move is a decision, three is a pattern. */
export const SUGGESTION_THRESHOLD = 3;

const extsOf = (paths: string[]): Set<string> =>
  new Set(
    paths
      .map((path) => {
        const name = path.slice(path.lastIndexOf("\\") + 1);
        const dot = name.lastIndexOf(".");
        return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
      })
      .filter(Boolean),
  );

const folderOf = (path: string): string => normalise(path).split("\\").slice(0, -1).join("\\");

/** Does an existing rule already send these extensions there? */
function alreadyCovered(existing: AutoRule[], ext: string, destination: string): boolean {
  const target = destination.toLowerCase();
  return existing.some((rule) => {
    if (rule.action.type !== "move") return false;
    const ruleFolder = normalise(rule.action.folder);
    const pointsThere =
      ruleFolder.toLowerCase() === target || target.toLowerCase().endsWith(`\\${ruleFolder.toLowerCase()}`) || isAbsolute(rule.action.folder) && ruleFolder.toLowerCase() === target;
    if (!pointsThere) return false;
    return rule.conditions.some(
      (condition) => condition.field === "ext" && list(condition.value).includes(ext),
    );
  });
}

/**
 * The rules a person would have written if they had the time.
 *
 * Every arrange run leaves ops behind (`from` → `to`). Grouping those by
 * destination and extension turns "I have filed nine PDFs into Papers by hand this
 * week" into a rule, without asking anyone to describe a habit they already have.
 * History is the input, so nothing is inferred from anywhere but the user's own
 * moves — and anything a rule already covers is not suggested again.
 */
export function rulesFromHistory(
  actions: UndoRecord[],
  root: string,
  existing: AutoRule[] = [],
  now = Date.now(),
): RuleSuggestion[] {
  const groups = new Map<string, { destination: string; exts: Set<string>; count: number }>();

  for (const action of actions) {
    if (action.undone || !action.ops || action.ops.length === 0) continue;
    for (const op of action.ops) {
      if (!op.from || !op.to) continue;
      const destination = folderOf(op.to);
      if (!destination) continue;
      // A rename inside the same folder is not a filing habit.
      if (destination.toLowerCase() === folderOf(op.from).toLowerCase()) continue;
      const [ext] = [...extsOf([op.from])];
      if (!ext) continue;
      const key = `${destination.toLowerCase()}\u0000${ext}`;
      const group = groups.get(key);
      if (group) {
        group.count += 1;
        continue;
      }
      groups.set(key, { destination, exts: new Set([ext]), count: 1 });
    }
  }

  // One suggestion per destination, with every extension that went there.
  const byDestination = new Map<string, { destination: string; exts: Set<string>; count: number }>();
  for (const group of groups.values()) {
    const key = group.destination.toLowerCase();
    const merged = byDestination.get(key);
    if (!merged) {
      byDestination.set(key, { destination: group.destination, exts: new Set(group.exts), count: group.count });
      continue;
    }
    for (const ext of group.exts) merged.exts.add(ext);
    merged.count += group.count;
  }

  const suggestions: RuleSuggestion[] = [];
  const normalisedRoot = normalise(root);
  for (const group of byDestination.values()) {
    if (group.count < SUGGESTION_THRESHOLD) continue;
    const exts = [...group.exts].sort();
    const fresh = exts.filter((ext) => !alreadyCovered(existing, ext, group.destination));
    if (fresh.length === 0) continue;

    const underRoot =
      normalisedRoot &&
      group.destination.toLowerCase().startsWith(`${normalisedRoot.toLowerCase()}\\`);
    const folder = underRoot ? group.destination.slice(normalisedRoot.length + 1) : group.destination;
    const label = folder.split("\\").slice(-1)[0] || folder;
    const suggestion: RuleSuggestion = {
      id: `habit-${group.destination.toLowerCase()}-${fresh.join("-")}`,
      exts: fresh,
      destination: group.destination,
      folder,
      count: group.count,
      rule: {
        id: `rule-habit-${Math.random().toString(36).slice(2, 8)}`,
        name: `${fresh.map((ext) => ext.toUpperCase()).join(" & ")} to ${label}`,
        enabled: true,
        watch: normalisedRoot ? [normalisedRoot] : [],
        subfolders: true,
        match: "all",
        conditions: [{ id: "c1", field: "ext", op: "is", value: fresh.join(", ") }],
        action: { type: "move", folder },
        onConflict: "rename",
        createdAt: new Date(now).toISOString(),
        filed: 0,
      },
    };
    suggestions.push(suggestion);
  }

  return suggestions.sort((a, b) => b.count - a.count).slice(0, 3);
}

/* ------------------------------------------------------------------ */
/* Quick rules (the one-click presets File Arbor ships)                */
/* ------------------------------------------------------------------ */

export interface QuickRule {
  id: string;
  label: string;
  /** Extensions this preset files. */
  ext: string[];
  folder: string;
  blurb: string;
}

export const QUICK_RULES: QuickRule[] = [
  { id: "images", label: "Images", ext: ["jpg", "jpeg", "png", "gif", "webp", "heic", "bmp", "tif", "tiff", "svg"], folder: "Images", blurb: "photos and screenshots" },
  { id: "documents", label: "Documents", ext: ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "md", "csv", "rtf", "odt"], folder: "Documents", blurb: "papers, sheets and slides" },
  { id: "videos", label: "Videos", ext: ["mp4", "mkv", "avi", "mov", "wmv", "webm", "m4v", "mpg"], folder: "Videos", blurb: "footage and clips" },
  { id: "audio", label: "Audio", ext: ["mp3", "wav", "flac", "aac", "ogg", "m4a", "aiff", "wma"], folder: "Audio", blurb: "music and recordings" },
  { id: "archives", label: "Archives", ext: ["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "iso"], folder: "Archives", blurb: "packs and images" },
  { id: "installers", label: "Installers", ext: ["exe", "msi", "msix", "appx", "dmg", "pkg"], folder: "Installers", blurb: "setups you will never open again" },
  { id: "code", label: "Code", ext: ["js", "ts", "tsx", "py", "rs", "go", "java", "cs", "rb", "php", "html", "css", "json", "yml", "yaml"], folder: "Code", blurb: "source and configs" },
];

export const QUICK_RULE_BY_ID = new Map(QUICK_RULES.map((quick) => [quick.id, quick]));

/** A ready-to-use rule for one preset, pointed at a folder. */
export function quickRule(id: string, watch: string, folder?: string): AutoRule {
  const quick = QUICK_RULE_BY_ID.get(id) ?? QUICK_RULES[0];
  return {
    id: `rule-${quick.id}-${Math.random().toString(36).slice(2, 8)}`,
    name: `File ${quick.label.toLowerCase()}`,
    enabled: true,
    watch: watch ? [watch] : [],
    subfolders: false,
    match: "all",
    conditions: [{ id: "c1", field: "ext", op: "is", value: quick.ext.join(", ") }],
    action: { type: "move", folder: folder ?? quick.folder },
    onConflict: "rename",
    createdAt: new Date().toISOString(),
    filed: 0,
  };
}

/** One line a person can check at a glance: "If extension is pdf → move to Papers". */
export function describeCondition(condition: RuleCondition): string {
  const field = FIELD_LABEL[condition.field].toLowerCase();
  const value = condition.field === "kind" ? (KIND_LABEL[condition.value.trim() as FileKind] ?? condition.value) : condition.value;
  return `${field} ${OP_LABEL[condition.op]} ${value}`;
}

export function describeRule(rule: AutoRule): string {
  const condition =
    rule.conditions.length === 0
      ? "every file"
      : rule.conditions.length === 1
        ? describeCondition(rule.conditions[0])
        : `${rule.match === "any" ? "any of" : "all"} ${rule.conditions.length} conditions`;
  const action =
    rule.action.type === "recycle" ? "send it to the Recycle Bin" : `move it to ${rule.action.folder || "…"}`;
  const renamed = rule.rename?.trim() ? ` and rename it to “${rule.rename}”` : "";
  return `If ${condition} → ${action}${renamed}`;
}

/** What is wrong with a rule, in the words the editor needs. */
export function validateRule(rule: AutoRule): string[] {
  const problems: string[] = [];
  if (!rule.name.trim()) problems.push("Give the rule a name.");
  if (rule.watch.length === 0) problems.push("Pick at least one folder to watch.");
  if (rule.action.type === "move" && !rule.action.folder.trim()) problems.push("Say where matching files should go.");
  for (const condition of rule.conditions) {
    if (condition.field === "kind" && !KINDS.includes(condition.value.trim() as FileKind)) {
      problems.push(`“${KIND_LABEL[(condition.value.trim() as FileKind)] ?? condition.value}” is not a kind — pick one of ${KINDS.map((kind) => KIND_LABEL[kind]).join(", ")}.`);
    }
    if (condition.field === "size" && !Number.isFinite(parseSize(condition.value))) {
      problems.push(`“${condition.value}” is not a size — try 10MB or 500KB.`);
    }
    if (condition.field === "age" && !Number.isFinite(parseAge(condition.value))) {
      problems.push(`“${condition.value}” is not an age — try 30d or 2w.`);
    }
    if (condition.field === "name" && condition.op === "matches" && !safeRegex(condition.value)) {
      problems.push(`“${condition.value}” is not a valid pattern.`);
    }
  }
  return problems;
}

/** Rules are data from localStorage; anything malformed is dropped, not trusted. */
export function sanitiseRules(value: unknown): AutoRule[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is AutoRule => Boolean(entry) && typeof entry === "object" && typeof (entry as AutoRule).id === "string")
    .map((rule) => ({
      ...rule,
      enabled: Boolean(rule.enabled),
      watch: Array.isArray(rule.watch) ? rule.watch.filter((path) => typeof path === "string") : [],
      subfolders: Boolean(rule.subfolders),
      match: rule.match === "any" ? "any" : "all",
      conditions: Array.isArray(rule.conditions)
        ? rule.conditions
            .filter((condition) => condition && typeof condition.field === "string")
            .map((condition, index) => ({
              id: condition.id || `c${index}`,
              field: condition.field,
              op: condition.op,
              value: typeof condition.value === "string" ? condition.value : "",
            }))
        : [],
      action:
        rule.action && rule.action.type === "recycle"
          ? { type: "recycle" }
          : { type: "move", folder: String((rule.action as { folder?: string })?.folder ?? "") },
      onConflict: rule.onConflict === "skip" ? "skip" : "rename",
      rename: typeof rule.rename === "string" && rule.rename.trim() ? rule.rename : undefined,
    }));
}
