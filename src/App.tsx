import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AboutDialog, APP_VERSION } from "./components/AboutDialog";
import { CommandPalette, type Command } from "./components/CommandPalette";
import { FileList, type FolderRow } from "./components/FileList";
import { PreviewPane } from "./components/PreviewPane";
import {
  TABS,
  THEMES,
  TopBar,
  VIEWS,
  VIEW_BY_ID,
  defaultView,
  tabOf,
  viewsOf,
  type TabId,
  type ViewId,
} from "./components/TopBar";

import { PanelBoundary } from "./components/PanelBoundary";
import { useAnalysis } from "./lib/useAnalysis";
import {
  beginJournal,
  closeJournal,
  forgetRecentFolder,
  isExcluded,
  noteRecentFolder,
  readExcludedFolders,
  readHistory,
  readJournal,
  readRecentFolders,
  verifyHistory,
  writeExcludedFolders,
  writeHistory,
  type JournalEntry,
} from "./lib/organizer/durability";
import {
  compareFolders,
  comparePlan as buildComparePlan,
  normalizeRoot,
  sameRoot,
  type ComparePlan,
  type CompareReport,
  type CompareSide,
} from "./lib/organizer/compare";
import { ArrangeTab, type ArrangePreset } from "./components/tabs/ArrangeTab";
import { CompareTab } from "./components/tabs/CompareTab";
import { DuplicatesTab } from "./components/tabs/DuplicatesTab";
import { FoldersTab } from "./components/tabs/FoldersTab";
import { InsightsTab } from "./components/tabs/InsightsTab";
import { LogTab } from "./components/tabs/LogTab";
import { RenameTab, type RenameMode } from "./components/tabs/RenameTab";
import { RulesTab } from "./components/tabs/RulesTab";
import { Icon } from "./components/Icon";
import { Spinner } from "./components/ui";
import {
  DEFAULT_DUPLICATE_FILTER,
  DEFAULT_DUPLICATE_OPTIONS,
  DEFAULT_RENAME_OPTIONS,
  FOLDER_COLORS,
  applyFolderRename,
  applyRename,
  arrangePlan,
  buildInsights,
  filterDuplicateGroups,
  findDuplicates,
  formatDate,
  humanBytes,
  pickKeeper,
  presetForKind,
  summarizeArrange,
  uid,
  visualDuplicateGroups,
  type DuplicateFilter,
  type KeeperStrategy,
} from "./lib/organizer/engine";
import { DEMO_FOLDER_STYLES, DEMO_LOG, DEMO_ROOT, MOCK_EMPTY_DIRS, MOCK_FILES, MOCK_FOLDERS } from "./lib/organizer/mockData";
import { recordHabits } from "./lib/organizer/memory";
import { buildTree, childFolders, parentOf, topSegmentOf } from "./lib/organizer/tree";
import { emptiedFolders, planFolderMoves, runnableFolderMoves, type FolderStrategy } from "./lib/organizer/folders";
import {
  buildHousePlan,
  houseCreatedFolders,
  housePathFor,
  HOUSE_NAME,
  HOUSE_SHAPES,
  reshapeHouse,
  type HouseShape,
} from "./lib/organizer/house";
import { classifyEmptyFolders } from "./lib/organizer/empty";
import { detectProjects, scatteredProjects } from "./lib/organizer/projects";
import { findProtection, protectionLabel } from "./lib/organizer/protections";
import {
  exportAll,
  importAll,
  readSettings,
  resetLearned,
  writeSettings,
  type Settings,
} from "./lib/organizer/settings";
import { applyTemplate, describeTemplate, learnTemplate, type StructureTemplate } from "./lib/organizer/templates";
import {
  evaluateRules,
  groupRuleMatches,
  rulesFromHistory,
  uniquifyNames,
  type AutoRule,
  type RuleEvaluation,
  type RuleMatch,
} from "./lib/organizer/rules";
import {
  readAutoMode,
  readRules,
  writeAutoMode,
  writeRules,
  type AutoMode,
} from "./lib/organizer/rulesStore";
import { SettingsTab } from "./components/tabs/SettingsTab";
import { EmptyReview } from "./components/EmptyReview";
import { TemplatePreview, type TemplatePlanView } from "./components/TemplatePreview";
import {
  applyFolderStyle,
  commitRename,
  deleteDuplicates,
  executeArrange,
  executeFolderMoves,
  imageSignatures,
  isTauri,
  listFolders,
  listenScanProgress,
  pathsExist,
  pickFolder,
  pruneEmptyFolders,
  refreshShell,
  renameFolders,
  startupFolder,
  toggleDesktopIni,
  resetFolderStyle,
  revealInExplorer,
  revertFiles,
  saveTextFile,
  restoreDeleted,
  restoreFolders,
  scanFolder,
  type FolderEntry,
  type ScanProgress,
  type Signature,
} from "./lib/organizer/bridge";
import type {
  AppFile,
  ArrangeItem,
  ArrangeRule,
  DuplicateGroup,
  FolderRenameRow,
  FolderStyle,
  Insight,
  InsightAction,
  LogEntry,
  LogKind,
  RenameOptions,
  RenameRow,
  StylePreset,
  StyleStep,
  UndoOp,
  UndoRecord,
} from "./lib/organizer/types";
import { DEFAULT_SIZE_RANGES, DEFAULT_SMART_OPTIONS, STYLE_PRESETS } from "./lib/organizer/types";
import { readFolder } from "./lib/organizer/folderkind";

/** The scanner stops here so a runaway folder cannot exhaust memory. */
const SCAN_LIMIT = 100_000;

/** Stable empty result: a fresh array every render would re-trigger memos. */
const EMPTY_GROUPS: DuplicateGroup[] = [];
const EMPTY_INSIGHTS: Insight[] = [];

/** Human names for the panel boundary: "Duplicates could not be drawn". */
/** What to call a panel if it fails to draw — the view's own name, not its tab's. */
const PANEL_NAMES: Record<ViewId, string> = Object.fromEntries(
  VIEWS.map((view) => [view.id, view.label]),
) as Record<ViewId, string>;

const INITIAL_RULE: ArrangeRule = {
  mode: "profession",
  dateGranularity: "month",
  sizeRanges: DEFAULT_SIZE_RANGES,
  similarityThreshold: 82,
  action: "move",
  dryRun: true,
  structureId: "general:role",
  smart: DEFAULT_SMART_OPTIONS,
  reuseExisting: true,
  mergeDuplicates: true,
  protectSystem: true,
};

const PRESETS: ArrangePreset[] = [
  { id: "smart", label: "Smart organise", patch: { mode: "smart", action: "move", dryRun: true } },
  { id: "tidy", label: "Tidy by type", patch: { mode: "type", action: "move", dryRun: true } },
  { id: "photos", label: "Photos by month", patch: { mode: "date", dateGranularity: "month" } },
  { id: "big", label: "Big files", patch: { mode: "size", sizeRanges: DEFAULT_SIZE_RANGES.slice(3) } },
  { id: "similar", label: "Similar names", patch: { mode: "similarity", similarityThreshold: 85 } },
  { id: "ext", label: "Per extension", patch: { mode: "ext" } },
];

const baseName = (path: string) => path.split(/[\\/]+/).filter(Boolean).pop() ?? path;

/** Images are hashed in batches so the UI can breathe (and be cancelled). */
const HASH_BATCH = 24;

function loadCustomFolders(): FolderEntry[] {
  try {
    const raw = localStorage.getItem("arrangeit.customFolders");
    return raw ? (JSON.parse(raw) as FolderEntry[]) : [];
  } catch {
    return [];
  }
}

function loadPreference<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(key) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

type Toast = { id: string; message: string; kind: "ok" | "error" };
type EffectLevel = "auto" | "high" | "low";

/** A single unit of work shown in the status bar. Cancelling only discards results. */
interface Task {
  id: string;
  label: string;
  startedAt: number;
  cancellable: boolean;
}

/** Every ancestor of a planned folder, including itself. */
function folderParents(folder: string): string[] {
  const parts = folder.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

export default function App() {
  const tauri = useMemo(() => isTauri(), []);

  const [theme, setTheme] = useState<string>(() => loadPreference("arrangeit.theme", "dusk"));
  const [effects, setEffects] = useState<EffectLevel>(() => loadPreference<EffectLevel>("arrangeit.effects", "auto"));
  // One remembered view, so reopening the app lands where you left it. The tab is
  // derived, which is what keeps the header and the panel from disagreeing.
  const [view, setView] = useState<ViewId>(() => {
    try {
      const stored = localStorage.getItem("arrangeit.view");
      // 2.10.0 called the History screen "activity"; anyone who last used it should
      // land back on it rather than on the default.
      const migrated = stored === "activity" ? "history" : stored;
      if (migrated && VIEW_BY_ID.has(migrated as ViewId)) return migrated as ViewId;
    } catch {
      /* storage off: the default is fine */
    }
    return "arrange";
  });
  const tab: TabId = tabOf(view);

  useEffect(() => {
    try {
      localStorage.setItem("arrangeit.view", view);
    } catch {
      /* see above */
    }
  }, [view]);
  const [paletteOpen, setPaletteOpen] = useState(false);

  /* ---- filesystem state: never seeded with demo data in the packaged app ---- */
  const [files, setFiles] = useState<AppFile[]>(() => (tauri ? [] : MOCK_FILES));
  const [root, setRoot] = useState<string>(() => (tauri ? "" : DEMO_ROOT));
  const [folders, setFolders] = useState<FolderEntry[]>(() =>
    tauri
      ? []
      : MOCK_FOLDERS.map((f) => ({ name: f.name, path: `${DEMO_ROOT}\\${f.name}`, files: f.count, bytes: f.bytes })),
  );
  const [customFolders, setCustomFolders] = useState<FolderEntry[]>(loadCustomFolders);
  const [styles, setStyles] = useState<Record<string, FolderStyle>>(() => {
    if (tauri) return {};
    const mapped: Record<string, FolderStyle> = {};
    for (const [name, style] of Object.entries(DEMO_FOLDER_STYLES)) {
      mapped[`${DEMO_ROOT}\\${name}`] = { ...style, path: `${DEMO_ROOT}\\${name}` };
    }
    return mapped;
  });
  const [appliedStyles, setAppliedStyles] = useState<Set<string>>(() => (tauri ? new Set() : new Set(Object.keys(styles))));

  const [selection, setSelection] = useState<Set<string>>(() =>
    tauri ? new Set() : new Set(MOCK_FILES.slice(0, 6).map((f) => f.id)),
  );
  const [activeId, setActiveId] = useState<string | null>(tauri ? null : (MOCK_FILES[0]?.id ?? null));
  // The demo's files live in subfolders, so it opens with them read. The desktop
  // app stays flat first: a huge Downloads scan must be instant.
  const [recursive, setRecursive] = useState(() => !isTauri());
  /**
   * Every directory under the root, from the last scan. The demo starts with the
   * folders its disk holds — including the empty ones — so the empty-folder
   * review has something to review before the first scan.
   */
  const [dirs, setDirs] = useState<string[]>(() => (isTauri() ? [] : MOCK_EMPTY_DIRS));
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [folderStrategy, setFolderStrategyState] = useState<FolderStrategy>(() => {
    try {
      const saved = localStorage.getItem("arrangeit.folderStrategy");
      // "content" was 2.1's name for "kind".
      if (saved === "content") return "kind";
      if (saved === "similar" || saved === "purpose" || saved === "kind" || saved === "year") return saved;
      return "off";
    } catch {
      return "off";
    }
  });
  const setFolderStrategy = useCallback((next: FolderStrategy) => {
    setFolderStrategyState(next);
    try {
      localStorage.setItem("arrangeit.folderStrategy", next);
    } catch {
      /* ignore */
    }
  }, []);

  /* ---- task registry (replaces the old shared `busy` boolean) ---- */
  const [tasks, setTasks] = useState<Task[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const cancelled = useRef(new Set<string>());
  const busy = tasks.length > 0;

  const beginTask = useCallback((label: string, cancellable = false) => {
    const id = uid("task");
    setTasks((prev) => [...prev, { id, label, startedAt: Date.now(), cancellable }]);
    return id;
  }, []);

  const endTask = useCallback((id: string) => {
    cancelled.current.delete(id);
    setTasks((prev) => prev.filter((task) => task.id !== id));
  }, []);

  const cancelTask = useCallback((id: string) => {
    cancelled.current.add(id);
    setTasks((prev) => prev.filter((task) => task.id !== id));
  }, []);

  const isCancelled = useCallback((id: string) => cancelled.current.has(id), []);

  const [rule, setRule] = useState<ArrangeRule>(INITIAL_RULE);
  const [scope, setScope] = useState<"selected" | "all">("all");

  const [dupOptions, setDupOptions] = useState(DEFAULT_DUPLICATE_OPTIONS);
  const [dupFilter, setDupFilter] = useState<DuplicateFilter>(DEFAULT_DUPLICATE_FILTER);
  const [keeperStrategy, setKeeperStrategy] = useState<KeeperStrategy>("best");
  const [scanned, setScanned] = useState(!tauri);
  /** True when the scanner hit `SCAN_LIMIT` and some files are not shown. */
  const [scanTruncated, setScanTruncated] = useState(false);
  /** A run that began but never finished — written before it touched the disk. */
  const [interrupted, setInterrupted] = useState<JournalEntry | null>(() => readJournal());
  const [recentFolders, setRecentFolders] = useState<string[]>(() => readRecentFolders());
  const [excludedFolders, setExcludedFolders] = useState<string[]>(() => readExcludedFolders());
  const [scannedAt, setScannedAt] = useState<string | null>(null);
  const [visualGroups, setVisualGroups] = useState<DuplicateGroup[]>([]);
  const [keepers, setKeepers] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [ignoredGroups, setIgnoredGroups] = useState<Set<string>>(new Set());
  const [hashProgress, setHashProgress] = useState<{ done: number; total: number } | null>(null);

  /* ---- v2.6: comparing two folders --------------------------------- */
  const [compareLeft, setCompareLeft] = useState("");
  const [compareRight, setCompareRight] = useState("");
  const [compareHashed, setCompareHashed] = useState(true);
  const [compareReport, setCompareReport] = useState<CompareReport | null>(null);
  const [comparePreview, setComparePreview] = useState<ComparePlan | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);
  const hashing = hashProgress !== null;

  const [renameOptions, setRenameOptions] = useState<RenameOptions>(DEFAULT_RENAME_OPTIONS);
  const [renameMode, setRenameMode] = useState<RenameMode>("files");
  const [autoPreview, setAutoPreview] = useState<boolean>(() => loadPreference<string>("arrangeit.autoPreview", "off") === "on");
  const [aboutOpen, setAboutOpen] = useState(false);
  /** v2.5 — one page of settings for protection, learning, insights and empties. */
  const [settings, setSettings] = useState<Settings>(() => readSettings());
  const settingsRef = useRef<Settings>(settings);
  const [emptyReviewOpen, setEmptyReviewOpen] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [activeFolder, setActiveFolder] = useState<string>(() =>
    tauri ? "" : `${DEMO_ROOT}\\${MOCK_FOLDERS[0]?.name ?? ""}`,
  );
  const [steps, setSteps] = useState<StyleStep[] | null>(null);
  /** Where the house puts things: one root, areas at the top, or one level. */
  const [houseShape, setHouseShape] = useState<HouseShape>(() => {
    const stored = loadPreference<string>("arrangeit.houseShape", "rooted");
    return (HOUSE_SHAPES.find((shape) => shape.id === stored)?.id ?? "rooted") as HouseShape;
  });

  const chooseHouseShape = useCallback((shape: HouseShape) => {
    setHouseShape(shape);
    try {
      localStorage.setItem("arrangeit.houseShape", shape);
    } catch {
      // A private window without storage still gets the shape for this session.
    }
  }, []);
  const [autoBusy, setAutoBusy] = useState(false);
  const [bulkRemoving, setBulkRemoving] = useState(false);
  const [planBusy, setPlanBusy] = useState<string | null>(null);

  const [log, setLog] = useState<LogEntry[]>(() => (tauri ? [] : DEMO_LOG));
  // Every reversible action lives here for the life of the session. `undoStack`
  // is the same list with the undone ones filtered out, so History can show the
  // whole story — including what has already been put back.
  /** v2.6 — History survives a restart; verified before it is offered. */
  const [actions, setActions] = useState<UndoRecord[]>(() => readHistory());
  const undoStack = useMemo(() => actions.filter((action) => !action.undone), [actions]);
  const [toast, setToast] = useState<Toast | null>(null);
  // The plan empties the moment a real run files everything away — this keeps the
  // panel explaining what just happened instead of going blank.
  const [lastRun, setLastRun] = useState<{
    count: number;
    folders: number;
    action: "move" | "copy";
    emptied?: number;
  } | null>(null);

  const toastTimer = useRef<number | null>(null);
  const rollbacks = useRef(new Map<string, () => void>());
  // Folders a run created, so Undo can put an emptied bucket in the Recycle Bin
  // instead of leaving a hollow shell next to the folders it came from.
  const undoCreated = useRef(new Map<string, string[]>());
  const scanSeq = useRef(0);

  /* ---------------- chrome ---------------- */

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("arrangeit.theme", theme);
    } catch {
      /* private mode */
    }
  }, [theme]);

  useEffect(() => {
    const cores = navigator.hardwareConcurrency ?? 4;
    const level = effects === "auto" ? (cores <= 4 ? "low" : "high") : effects;
    document.documentElement.dataset.perf = level;
    try {
      localStorage.setItem("arrangeit.effects", effects);
    } catch {
      /* ignore */
    }
  }, [effects]);

  // One timer for every running task, not one per task.
  useEffect(() => {
    if (tasks.length === 0) return;
    setClock(Date.now());
    const id = window.setInterval(() => setClock(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [tasks.length]);

  useEffect(() => {
    try {
      localStorage.setItem("arrangeit.customFolders", JSON.stringify(customFolders));
    } catch {
      /* ignore */
    }
  }, [customFolders]);

  useEffect(() => {
    try {
      localStorage.setItem("arrangeit.autoPreview", autoPreview ? "on" : "off");
    } catch {
      /* ignore */
    }
  }, [autoPreview]);

  const showToast = useCallback((message: string, kind: "ok" | "error" = "ok") => {
    setToast({ id: uid("toast"), message, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  const pushLog = useCallback((kind: LogKind, message: string, detail?: string, actionId?: string) => {
    setLog((prev) =>
      [{ id: uid("log"), at: new Date().toISOString(), kind, message, detail, actionId }, ...prev].slice(0, 250),
    );
  }, []);

  /**
   * A tab failed to render and the boundary caught it. Clear the "busy" flags —
   * a panel that died mid-scan would otherwise leave the header spinning — and
   * write the failure to History, where the user will look first.
   */
  const handlePanelRecover = useCallback(() => {
    // Background work may have been what failed; drop the task chips so the
    // status bar does not keep spinning for something that is not running.
    setTasks([]);
    setPlanBusy(null);
    setHashProgress(null);
    pushLog("error", "A panel failed to draw", "Caught by the panel boundary — your files were not touched.");
  }, [pushLog]);

  /** Records an action in History. Returns its id so the log line can point at it. */
  const pushUndo = useCallback((record: UndoRecord | null, extra?: Partial<UndoRecord>) => {
    if (!record) return undefined;
    const stamped: UndoRecord = { ...record, ...extra, at: record.at ?? new Date().toISOString() };
    setActions((prev) => [...prev, stamped].slice(-100));
    return stamped.id;
  }, []);

  /* ---- v2.6: History that survives a restart ---------------------- */

  // Written on every change: the list is small, and a lost History is the one
  // thing people notice after a crash.
  useEffect(() => {
    writeHistory(actions);
  }, [actions]);

  // Checked once against the disk. An action whose files have moved stays in
  // History as a record, but it stops offering an undo that cannot work.
  useEffect(() => {
    const stored = readHistory();
    if (stored.length === 0) return;
    let alive = true;
    void (async () => {
      try {
        const destinations = stored.flatMap((record) => (record.ops ?? []).map((op) => op.to));
        if (destinations.length === 0) return;
        const answers = await pathsExist(destinations);
        if (!alive) return;
        const present = new Set(destinations.filter((_, index) => answers[index]));
        setActions((current) => (current.length === 0 ? verifyHistory(stored, (path) => present.has(path)) : current));
      } catch {
        /* an unverifiable History is still a readable one */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ---- v2.5: settings, protection, learning ----------------------- */

  const applySettings = useCallback((next: Settings) => {
    const written = writeSettings(next);
    settingsRef.current = written;
    setSettings(written);
  }, []);

  const userProtections = useMemo(
    () => settings.protection.entries.filter((entry) => entry.source === "user"),
    [settings.protection.entries],
  );

  /** Absolute path for a folder relative to the current root. */
  const absoluteOf = useCallback(
    (rel: string) => {
      const base = root.replace(/[\\/]+$/, "");
      const clean = rel.replace(/^[\\/]+|[\\/]+$/g, "").replace(/\//g, "\\");
      return base ? `${base}\\${clean}` : clean;
    },
    [root],
  );

  /** The user's own protection covering this folder, if any. */
  const protectedEntryFor = useCallback(
    (rel: string) =>
      findProtection(absoluteOf(rel), userProtections, settings.protection.inheritByDefault),
    [absoluteOf, settings.protection.inheritByDefault, userProtections],
  );

  const isFolderProtected = useCallback(
    (path: string) => {
      const entry = findProtection(path, userProtections, settings.protection.inheritByDefault);
      return Boolean(entry && entry.source === "user");
    },
    [settings.protection.inheritByDefault, userProtections],
  );

  /** The sentence a protected folder carries into the plan. */
  const protectionReasonFor = useCallback(
    (rel: string) => {
      const entry = protectedEntryFor(rel);
      if (!entry) return null;
      return entry.reason?.trim() || `${protectionLabel(entry, root)} is protected from arranging`;
    },
    [protectedEntryFor, root],
  );

  const protectFolder = useCallback(
    (path: string, reason?: string) => {
      const current = settingsRef.current;
      const existing = current.protection.entries.filter(
        (entry) => entry.path.toLowerCase() !== path.toLowerCase(),
      );
      const entry = {
        id: `prot-${Date.now().toString(36)}`,
        path,
        reason: reason?.trim() || undefined,
        createdAt: new Date().toISOString(),
        source: "user" as const,
      };
      applySettings({ ...current, protection: { ...current.protection, entries: [...existing, entry] } });
      showToast(`Protected ${baseName(path)} — ArrangeIt will leave it alone`);
    },
    [applySettings, showToast],
  );

  const unprotectFolder = useCallback(
    (path: string) => {
      const current = settingsRef.current;
      const entries = current.protection.entries.filter(
        (entry) => entry.source === "system" || entry.path.toLowerCase() !== path.toLowerCase(),
      );
      applySettings({ ...current, protection: { ...current.protection, entries } });
      showToast(`${baseName(path)} can be arranged again`);
    },
    [applySettings, showToast],
  );

  /** Learns the shape of folder paths the user built, and offers it later. */
  const rememberTemplate = useCallback((paths: string[], name?: string) => {
    const template = learnTemplate(paths, name ? { name } : {});
    if (!template) return null;
    const current = settingsRef.current;
    const templates = [template, ...current.templates.filter((item) => item.id !== template.id)].slice(0, 12);
    applySettings({ ...current, templates });
    return template;
  }, [applySettings]);

  /** Anything a plain file revert cannot express (styles, the Recycle Bin). */
  const reverters = useRef(new Map<string, () => Promise<{ ok: boolean; detail: string }>>());

  // Copies of state the undo callbacks read without re-creating themselves.
  const stylesRef = useRef(styles);
  const appliedStylesRef = useRef(appliedStyles);
  const rootRef = useRef(root);
  useEffect(() => {
    stylesRef.current = styles;
  }, [styles]);
  useEffect(() => {
    appliedStylesRef.current = appliedStyles;
  }, [appliedStyles]);
  useEffect(() => {
    rootRef.current = root;
  }, [root]);

  /** A folder's look before a style action, so Undo can put it back. */
  const registerStyleRevert = useCallback(
    (undoId: string, entries: { folderPath: string; previous?: FolderStyle; wasApplied: boolean }[]) => {
      reverters.current.set(undoId, async () => {
        const base = rootRef.current.replace(/\\+$/, "");
        let restored = 0;
        for (const entry of entries) {
          if (entry.previous && entry.wasApplied) {
            await applyFolderStyle(entry.previous, base, false);
            const previous = entry.previous;
            setStyles((prev) => ({ ...prev, [entry.folderPath]: previous }));
            setAppliedStyles((prev) => new Set(prev).add(entry.folderPath));
          } else {
            await resetFolderStyle(base, baseName(entry.folderPath), entry.folderPath);
            setStyles((prev) => {
              const next = { ...prev };
              delete next[entry.folderPath];
              return next;
            });
            setAppliedStyles((prev) => {
              const next = new Set(prev);
              next.delete(entry.folderPath);
              return next;
            });
          }
          restored += 1;
        }
        return {
          ok: restored > 0,
          detail: `${restored} folder look${restored === 1 ? "" : "s"} put back`,
        };
      });
    },
    [],
  );

  /* ---------------- scanning ---------------- */

  const scanInto = useCallback(
    async (path: string, silent = false, recursiveOverride?: boolean) => {
      const run = scanSeq.current + 1;
      scanSeq.current = run;
      const task = beginTask("Scanning folder", true);
      try {
        // The "Subfolders" switch flips state and rescans in the same click, so the
        // new value has to be handed in — the callback still closes over the old one.
        const result = await scanFolder(path, recursiveOverride ?? recursive, false);
        // A newer scan (or a cancel) wins: stale results are dropped, never applied.
        if (isCancelled(task) || run !== scanSeq.current) return;

        setFiles(result.files);
        setRoot(result.root);
        setDirs(result.dirs ?? []);
        setSelection(new Set());
        setActiveId(result.files[0]?.id ?? null);
        setPending(new Set());
        setKeepers({});
        setScanned(false);
        setScannedAt(null);
        setVisualGroups([]);
        setIgnoredGroups(new Set());
        setSteps(null);

        const listed = await listFolders(result.root);
        if (isCancelled(task) || run !== scanSeq.current) return;
        setFolders(listed);
        setActiveFolder((current) => (listed.some((f) => f.path === current) ? current : (listed[0]?.path ?? "")));

        try {
          localStorage.setItem("arrangeit.lastRoot", result.root);
        } catch {
          /* ignore */
        }

        const bytes = result.files.reduce((sum, f) => sum + f.size, 0);
        setScanTruncated(result.truncated);
        setRecentFolders(noteRecentFolder(result.root));
        pushLog(
          "scan",
          `Scanned ${baseName(result.root) || result.root}`,
          `${result.files.length} files · ${humanBytes(bytes)} · ${result.elapsedMs} ms${
            result.truncated ? ` · stopped at the ${SCAN_LIMIT.toLocaleString()} file limit` : ""
          }`,
        );
        if (result.truncated) {
          // Say it out loud: "everything was checked" would be a lie here.
          showToast(`Showing the first ${result.files.length.toLocaleString()} files — scan a subfolder for the rest`, "error");
        } else if (!silent) {
          showToast(`Found ${result.files.length} files in ${result.elapsedMs} ms`);
        }
      } catch (error) {
        pushLog("error", "Scan failed", String(error));
        showToast("Could not read that folder", "error");
      } finally {
        setScanProgress(null);
        endTask(task);
      }
    },
    [beginTask, endTask, isCancelled, pushLog, recursive, showToast],
  );

  // Launch target: the folder passed on the command line (Explorer context menu)
  // wins over last session's folder. Flat by default, so it is instant.
  useEffect(() => {
    if (!tauri) return;
    let last = "";
    try {
      last = localStorage.getItem("arrangeit.lastRoot") ?? "";
    } catch {
      last = "";
    }
    void (async () => {
      const requested = await startupFolder();
      const target = requested || last;
      if (target) await scanInto(target, true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live scan progress from the Rust scanner (or the demo's stand-in).
  useEffect(() => {
    let off: (() => void) | undefined;
    let alive = true;
    void listenScanProgress((progress) => {
      if (!alive) return;
      setScanProgress(progress.stage === "done" ? null : progress);
    }).then((stop) => {
      if (alive) off = stop;
      else stop();
    });
    return () => {
      alive = false;
      off?.();
    };
  }, []);

  const chooseFolder = useCallback(async () => {
    const picked = await pickFolder();
    if (!picked) {
      if (!tauri) showToast("Folder picking needs the desktop app — this is the browser demo.");
      return;
    }
    await scanInto(picked);
  }, [scanInto, showToast, tauri]);

  const addStyleFolder = useCallback(async () => {
    const picked = await pickFolder("Choose any folder to style");
    if (!picked) {
      if (!tauri) showToast("Adding folders needs the desktop app — this is the browser demo.");
      return;
    }
    const entry: FolderEntry = { name: baseName(picked), path: picked, files: 0, bytes: 0 };
    setCustomFolders((prev) => (prev.some((folder) => folder.path === picked) ? prev : [...prev, entry]));
    setActiveFolder(picked);
    setSteps(null);
    setView("styles");
    showToast(`${entry.name} is ready to style`);
  }, [showToast, tauri]);

  const runScan = useCallback(() => {
    if (root) void scanInto(root);
    else void chooseFolder();
  }, [chooseFolder, root, scanInto]);

  /* ---------------- derived plans ---------------- */

  const allFolders = useMemo(() => {
    const seen = new Set<string>();
    const merged: FolderEntry[] = [];
    for (const folder of [...folders, ...customFolders]) {
      if (seen.has(folder.path)) continue;
      seen.add(folder.path);
      merged.push(folder);
    }
    return merged;
  }, [folders, customFolders]);

  const selectedFiles = useMemo(() => files.filter((f) => selection.has(f.id)), [files, selection]);
  /** Files the user told us to leave alone, still shown but never planned. */
  const excludedCount = useMemo(
    () => (excludedFolders.length === 0 ? 0 : files.filter((file) => isExcluded(file.path, excludedFolders)).length),
    [excludedFolders, files],
  );

  const scopedFiles = useMemo(() => {
    const base = scope === "selected" && selectedFiles.length > 0 ? selectedFiles : files;
    if (excludedFolders.length === 0) return base;
    return base.filter((file) => !isExcluded(file.path, excludedFolders));
  }, [excludedFolders, files, scope, selectedFiles]);

  /** The folders that already exist — the plan is reconciled against these. */
  const tree = useMemo(() => buildTree(files, root, dirs), [files, root, dirs]);

  /**
   * The folders sitting in the folder being arranged. They are listed above the
   * files and open on click — the panel used to show files only, so a folder
   * that had just been arranged (everything inside a new bucket) read as empty.
   */
  const childFolderRows = useMemo<FolderRow[]>(
    () => childFolders(folders, tree, root),
    [folders, root, tree],
  );

  const parentPath = useMemo(() => parentOf(root), [root]);
  const canGoUp = Boolean(parentPath) && (tauri || root.toLowerCase() !== DEMO_ROOT.toLowerCase());

  const openFolder = useCallback(
    async (path: string) => {
      if (!path) return;
      if (!tauri) {
        const base = DEMO_ROOT.toLowerCase();
        const target = path.toLowerCase();
        if (target !== base && !target.startsWith(`${base}\\`) && !target.startsWith(`${base}/`)) {
          showToast("That folder is outside the demo — install the desktop app to browse your PC.");
          return;
        }
      }
      if (path.toLowerCase() === root.toLowerCase()) return;
      await scanInto(path);
    },
    [root, scanInto, showToast, tauri],
  );

  /**
   * One folder: the whole pile at the top of the root becomes a small tree,
   * whatever the names are. This is the answer to "128 folders in Downloads".
   */
  /**
   * How deep inside the house the current folder is: 0 = above it, 1 = the house
   * itself, 2+ = an area or a leaf inside it.
   */
  const houseDepth = useMemo(() => {
    const segments = root.split(/[\\/]/).filter(Boolean).map((segment) => segment.toLowerCase());
    const index = segments.lastIndexOf(HOUSE_NAME.toLowerCase());
    return index < 0 ? 0 : segments.length - index;
  }, [root]);

  const housePlan = useMemo(
    // The whole scan, not the selection: the house is about the folder, not
    // about the six files someone ticked.
    () =>
      buildHousePlan(files, root, tree, {
        shallow: files.length === 0,
        inside: houseDepth === 1,
        isProtected: protectionReasonFor,
      }),
    [files, houseDepth, protectionReasonFor, root, tree],
  );

  /**
   * The same plan, in the shape the person asked for. Re-shaped rather than
   * re-planned: the folders, areas and moves stay what they were, only the
   * paths above them change.
   */
  const shapedHouse = useMemo(() => reshapeHouse(housePlan, houseShape, tree), [housePlan, houseShape, tree]);

  const plan = useMemo(
    () =>
      arrangePlan(scopedFiles, rule, root, {
        tree,
        reuse: rule.reuseExisting !== false,
        merge: rule.mergeDuplicates !== false,
        protect: rule.protectSystem !== false,
        respectFolders: rule.respectFolders !== false,
        // Once the house stands, a file run files *into* it instead of opening
        // a new pile at the top.
        // Once the house stands, a file run files *into* it instead of opening a
        // new pile at the top. With the "areas at the top" shape there is no root
        // to wait for: the areas *are* the top level, so every run lands in them.
        house: houseShape === "areas" ? "" : shapedHouse.houseExists ? shapedHouse.rootRel : undefined,
        houseShape,
        // v2.5 — the user's protections, and folders a template may force.
        protections: settings.protection.entries,
        inheritProtections: settings.protection.inheritByDefault,
        forceFolders: settings.house.forceFolders,
      }),
    [houseShape, scopedFiles, rule, root, settings, shapedHouse.houseExists, shapedHouse.rootRel, tree],
  );
  const items = plan.items;
  const summary = useMemo(() => summarizeArrange(items), [items]);

  /**
   * Organising the folders themselves. The file plan's own folders are off
   * limits: moving a folder that is about to receive files would be a race.
   */
  const folderPlan = useMemo(() => {
    if (folderStrategy === "off") return { moves: [], groups: [] };
    const destinations = new Set<string>();
    for (const folder of [...plan.created, ...plan.reuse.map((note) => note.to), ...plan.folders.values()]) {
      const top = topSegmentOf(folder);
      if (top) destinations.add(top.toLowerCase());
    }
    const existing = new Set(
      [...tree.nodes.values()].filter((node) => node.depth === 1).map((node) => node.name.toLowerCase()),
    );
    return planFolderMoves(scopedFiles, root, tree, {
      strategy: folderStrategy,
      destinations,
      existing,
      isProtected: protectionReasonFor,
    });
  }, [folderStrategy, plan, protectionReasonFor, root, scopedFiles, tree]);
  const folderMoves = folderPlan.moves;
  const runnableFolders = useMemo(() => runnableFolderMoves(folderPlan), [folderPlan]);

  const handleOrganiseFolders = useCallback(async () => {
    if (runnableFolders.length === 0) return;
    const task = beginTask(`Organising ${runnableFolders.length} folders`);
    try {
      const outcome = await executeFolderMoves(
        root,
        runnableFolders.map((move) => ({ from: move.from, to: move.to })),
        rule.dryRun,
      );
      const undoId = pushUndo(outcome.undo);
      if (undoId) undoCreated.current.set(undoId, runnableFolders.map((move) => move.target));
      pushLog(
        "arrange",
        `${rule.dryRun ? "Dry run: " : ""}${outcome.performed} folder${outcome.performed === 1 ? "" : "s"} → ${new Set(runnableFolders.map((move) => move.to || "root")).size} container${new Set(runnableFolders.map((move) => move.to || "root")).size === 1 ? "" : "s"}`,
        runnableFolders.map((move) => `${move.from} → ${move.target}`).join(", "),
        undoId,
      );
      if (!rule.dryRun) {
        await scanInto(root, true);
        showToast(`Organised ${outcome.performed} folders — Ctrl+Z to undo`);
      } else {
        showToast(`Dry run — ${runnableFolders.length} folders would move`);
      }
    } catch (error) {
      pushLog("error", "Organising folders failed", String(error));
      showToast("Could not move those folders", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, pushLog, pushUndo, root, rule.dryRun, runnableFolders, scanInto, showToast]);

  const handleFoldHouse = useCallback(async () => {
    const folds = shapedHouse.moves;
    if (folds.length === 0) return;
    const task = beginTask(`Folding ${folds.length} folders into ${HOUSE_NAME}`);
    try {
      const outcome = await executeFolderMoves(
        root,
        folds.map((move) => ({ from: move.from, to: move.to })),
        rule.dryRun,
      );
      const undo = outcome.undo
        ? {
            ...outcome.undo,
            label: `Folded ${folds.length} folder${folds.length === 1 ? "" : "s"} into ${HOUSE_NAME}`,
          }
        : null;
      const undoId = pushUndo(undo);
      if (undoId) undoCreated.current.set(undoId, houseCreatedFolders(shapedHouse));
      pushLog(
        "arrange",
        `${rule.dryRun ? "Dry run: " : ""}Folded ${outcome.performed || folds.length} folders into ${HOUSE_NAME}`,
        `${shapedHouse.areas.map((area) => `${area.name} (${area.folders})`).join(", ")}`,
        undoId,
      );
      if (!rule.dryRun) {
        await scanInto(root, true);
        showToast(
          `${folds.length} folders → ${shapedHouse.rootRel ? `${shapedHouse.rootRel}/` : "the top level"} (${shapedHouse.areas.length} areas) — Ctrl+Z to undo`,
        );
      } else {
        showToast(`Dry run — ${folds.length} folders would fold into ${shapedHouse.areas.length} areas`);
      }
    } catch (error) {
      pushLog("error", "Folding the folders failed", String(error));
      showToast("Could not fold those folders", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, pushLog, pushUndo, root, rule.dryRun, scanInto, shapedHouse, showToast]);

  /**
   * Duplicate detection runs off the render path. On a big folder it is the
   * slowest thing the app does besides insights, and doing it during render is
   * what made the window freeze (and look blank) right after a scan.
   */
  const groupAnalysis = useAnalysis<DuplicateGroup[]>(
    () => (scanned ? findDuplicates(files, dupOptions) : []),
    [files, dupOptions, scanned],
    EMPTY_GROUPS,
  );
  const baseGroups = groupAnalysis.value;
  const duplicateGroups = useMemo(() => {
    if (!dupOptions.byVisual || visualGroups.length === 0) return baseGroups;
    const seen = new Set(baseGroups.flatMap((group) => group.files.map((file) => file.path)));
    const known = new Set(files.map((file) => file.path));
    const extras = visualGroups.filter(
      (group) => group.files.every((file) => known.has(file.path)) && group.files.some((file) => !seen.has(file.path)),
    );
    return [...baseGroups, ...extras];
  }, [baseGroups, dupOptions.byVisual, files, visualGroups]);

  const visibleGroups = useMemo(
    () => filterDuplicateGroups(duplicateGroups, dupFilter).filter((group) => !ignoredGroups.has(group.id)),
    [duplicateGroups, dupFilter, ignoredGroups],
  );

  const renameRows = useMemo(() => applyRename(selectedFiles, renameOptions), [selectedFiles, renameOptions]);
  const folderRows: FolderRenameRow[] = useMemo(
    () => applyFolderRename(allFolders, renameOptions).filter((row) => row.path !== root),
    [allFolders, renameOptions, root],
  );

  const activeFile = useMemo(() => files.find((f) => f.id === activeId) ?? null, [files, activeId]);
  const activeTarget = useMemo(() => items.find((i) => i.file.id === activeId)?.targetFolder, [items, activeId]);
  const totalBytes = useMemo(() => files.reduce((sum, f) => sum + f.size, 0), [files]);
  const styledFolderNames = useMemo(() => new Set([...appliedStyles].map((path) => baseName(path))), [appliedStyles]);

  /* ---- v2.5: empty folders and related files ---------------------- */

  const emptyReport = useMemo(
    () =>
      classifyEmptyFolders(tree, {
        keep: settings.empty.keep,
        scaffoldNames: settings.empty.ignorePatterns,
        // A protected folder is not ours to question.
        skip: (rel) => Boolean(protectedEntryFor(rel)),
      }),
    [protectedEntryFor, settings.empty.ignorePatterns, settings.empty.keep, tree],
  );

  const projects = useMemo(() => detectProjects(files, root, { companions: "exclude" }), [files, root]);
  /** Scattered clusters — the ones the insight and the Arrange preview share. */
  const scattered = useMemo(() => scatteredProjects(projects), [projects]);

  /**
   * Insights wait for the first paint instead of blocking it, and keep the
   * previous result visible while a new one is worked out — the panel shows an
   * "analysing…" chip rather than emptying itself.
   */
  const insightAnalysis = useAnalysis<Insight[]>(
    () => {
      const built = buildInsights(
        files,
        allFolders.map((f) => ({ name: f.name, files: f.files, bytes: f.bytes })),
        duplicateGroups,
        styledFolderNames,
        {
          empties: emptyReport,
          projects,
          protections: userProtections,
          templates: settings.templates
            .filter((template) => template.source === "learned")
            .map((template) => ({ name: template.name, confidence: template.confidence, levels: template.levels })),
          templateThreshold: settings.learning.templateThreshold,
        },
      );
      const now = Date.now();
      return built.filter((insight) => {
        if (settings.insights.disabled.includes(insight.kind)) return false;
        const hiddenUntil = settings.insights.dismissed[insight.id];
        if (!hiddenUntil) return true;
        const until = Date.parse(hiddenUntil);
        return !Number.isFinite(until) || until < now;
      });
    },
    [allFolders, duplicateGroups, emptyReport, files, projects, settings, styledFolderNames, userProtections],
    EMPTY_INSIGHTS,
  );
  const insights = insightAnalysis.value;
  /** Something is being recomputed in the background — show it, do not blank it. */
  const analysing = insightAnalysis.stale || groupAnalysis.stale;

  // Default style entries for every discovered folder.
  useEffect(() => {
    setStyles((prev) => {
      let changed = false;
      const next = { ...prev };
      allFolders.forEach((folder, index) => {
        if (!next[folder.path]) {
          next[folder.path] = {
            folder: folder.name,
            path: folder.path,
            glyph: "folder",
            color: FOLDER_COLORS[index % FOLDER_COLORS.length],
            tooltip: "",
            hideSystemFiles: true,
          };
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [allFolders]);

  /* ---------------- selection ---------------- */

  const toggle = useCallback((id: string) => {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /** Moves the preview cursor without disturbing the selection. */
  const focusFile = useCallback((id: string) => setActiveId(id), []);

  /** Selection follows the cursor — that is what arrow-key auditioning means. */
  const focusAndSelect = useCallback((id: string) => {
    setActiveId(id);
    setSelection(new Set([id]));
  }, []);

  const stepActive = useCallback(
    (delta: number) => {
      if (files.length === 0) return;
      const current = files.findIndex((file) => file.id === activeId);
      const base = current < 0 ? (delta > 0 ? -1 : 0) : current;
      const next = files[Math.min(files.length - 1, Math.max(0, base + delta))];
      if (next) focusAndSelect(next.id);
    },
    [activeId, files, focusAndSelect],
  );

  const toggleAll = useCallback(() => {
    setSelection((prev) => (prev.size === files.length ? new Set() : new Set(files.map((f) => f.id))));
  }, [files]);

  /* ---------------- actions ---------------- */

  const handleArrange = useCallback(async () => {
    if (items.length === 0) return;
    const task = beginTask(rule.dryRun ? "Running dry run" : "Moving files");
    try {
      const snapshot = files;
      // Write down what is about to happen before it happens. If the app dies
      // mid-run, the next start finds this and says so instead of pretending.
      const journalId = `run-${Date.now()}`;
      if (!rule.dryRun) {
        beginJournal({
          id: journalId,
          kind: "arrange",
          label: `${rule.action === "copy" ? "Copying" : "Moving"} ${items.length} files`,
          paths: items.map((item) => item.file.path),
          detail: `${rule.mode} · ${rule.action}`,
        });
      }
      const outcome = await executeArrange(items, rule.action, rule.dryRun, root);
      if (!rule.dryRun) {
        closeJournal(journalId);
        setInterrupted(null);
      }
      const mergedSources = plan.prunable.length;
      const undoId = pushUndo(outcome.undo, {
        note: mergedSources > 0 ? `${mergedSources} duplicate folder${mergedSources === 1 ? "" : "s"} went to the Recycle Bin and stay there.` : undefined,
      });
      if (outcome.undo) {
        rollbacks.current.set(outcome.undo.id, () => setFiles(snapshot));
        undoCreated.current.set(outcome.undo.id, [...plan.created]);
      }

      if (rule.dryRun) {
        setLastRun(null);
        pushLog("arrange", `Dry run: ${items.length} files → ${summary.length} folders`, `${rule.mode} · ${rule.action}`);
        showToast(`Dry run — ${items.length} files would move into ${summary.length} folders`);
      } else {
        pushLog(
          "arrange",
          `${outcome.action === "move" ? "Moved" : "Copied"} ${outcome.performed} files into ${summary.length} folders`,
          outcome.failures ? `${outcome.failures} skipped (name clash or missing)` : undefined,
          undoId,
        );
        const moves = new Map(items.filter((i) => i.status === "ok").map((i) => [i.file.id, i]));
        setFiles((prev) =>
          prev.map((file) => {
            const plan = moves.get(file.id);
            if (!plan) return file;
            return { ...file, folder: plan.targetFolder, path: `${root}\\${plan.targetFolder}\\${file.name}` };
          }),
        );
        // The old listing is stale the moment files land in new buckets; the tree
        // already knows about them, so clear it rather than show both for a beat.
        setFolders([]);
        const listed = await listFolders(root);
        setFolders(listed);

        // Remember where things went, so the next plan agrees with you.
        const learned = recordHabits(
          items.filter((item) => item.status === "ok").map((item) => ({ file: item.file, folder: item.targetFolder })),
        );
        if (learned > 0) pushLog("arrange", `Remembered ${learned} placements`, "Smart will prefer these folders next time");

        // v2.5 — the shapes a person confirms are the shapes they like. This
        // only writes down what happened; it never decides anything on its own.
        if (settingsRef.current.learning.templates) {
          const shapes = rememberTemplate([
            ...new Set(items.filter((item) => item.status === "ok").map((item) => item.targetFolder)),
          ]);
          if (shapes && shapes.confidence >= 0.5) {
            pushLog(
              "arrange",
              `Learned a structure: ${describeTemplate(shapes)}`,
              `${Math.round(shapes.confidence * 100)}% of ${shapes.sampleCount} destinations · see Settings → Learning`,
            );
          }
        }

        // Folders that this run emptied are husks: the files have a new home and
        // an empty `sfx typo` next to `Audio` is exactly the clutter we are here
        // to remove. Merged duplicates go too. Both only ever touch empty
        // directories, through the Recycle Bin.
        const movedIds = new Set(items.filter((i) => i.status === "ok").map((i) => i.file.id));
        const nextFiles = snapshot.map((file) => {
          const target = items.find((item) => item.file.id === file.id && item.status === "ok");
          return target ? { ...file, path: target.targetPath } : file;
        });
        // Emptied source folders are only removed when asked: the folder you
        // arranged from is your structure, and a deleted directory is not
        // something Ctrl+Z can bring back.
        const leftEmpty = emptiedFolders(snapshot, nextFiles, root, movedIds);
        const husks = rule.cleanupEmptied ? leftEmpty : [];
        const candidates = [...new Set([...plan.prunable, ...husks])];

        if (candidates.length > 0) {
          const pruned = await pruneEmptyFolders(root, candidates);
          if (pruned.removed.length > 0) {
            pushLog("arrange", `Removed ${pruned.removed.length} emptied folder${pruned.removed.length === 1 ? "" : "s"}`, pruned.removed.join(", "));
            await scanInto(root, true);
          } else if (pruned.kept.length > 0) {
            pushLog("style", `${pruned.kept.length} duplicate folders still hold files`, pruned.kept.join(", "));
          }
        }

        setLastRun({
          count: outcome.performed,
          folders: summary.length,
          action: outcome.action,
          emptied: rule.cleanupEmptied ? 0 : leftEmpty.length,
        });
        showToast(`${outcome.action === "move" ? "Moved" : "Copied"} ${outcome.performed} files — Ctrl+Z to undo`);
      }
    } catch (error) {
      pushLog("error", "Arrange failed", String(error));
      showToast("Arrange failed — see History", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, files, items, plan, plan.prunable, pushLog, pushUndo, rememberTemplate, root, rule.action, rule.cleanupEmptied, rule.dryRun, rule.mode, scanInto, showToast, summary.length]);

  const togglePending = useCallback((fileId: string) => {
    setPending((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  }, []);

  const runDuplicateScan = useCallback(async () => {
    if (!root) {
      showToast("Choose a folder first", "error");
      return;
    }
    setScanned(true);
    setScannedAt(formatDate(new Date().toISOString(), true).split(" ").slice(-1)[0]);
    setIgnoredGroups(new Set());
    const groups = findDuplicates(files, dupOptions);
    pushLog(
      "duplicate",
      `Duplicate scan: ${groups.length} groups`,
      `${humanBytes(groups.reduce((sum, g) => sum + g.reclaimable, 0))} reclaimable`,
    );
    showToast(`${groups.length} duplicate group${groups.length === 1 ? "" : "s"} found`);

    const images = files.filter((file) => file.kind === "image");
    if (!dupOptions.byVisual || !tauri || images.length === 0) {
      setVisualGroups([]);
      return;
    }

    // Pixel pass: batched, cancellable, with real progress.
    const task = beginTask(`Comparing ${images.length} images`, true);
    setHashProgress({ done: 0, total: images.length });
    const collected: Signature[] = [];
    try {
      for (let index = 0; index < images.length; index += HASH_BATCH) {
        if (isCancelled(task)) break;
        setHashProgress({ done: index, total: images.length });
        const chunk = images.slice(index, index + HASH_BATCH);
        // Sequential batches keep memory flat and let the UI repaint between them.
        const signatures = await imageSignatures(chunk.map((file) => file.path));
        collected.push(...signatures);
      }
      if (!isCancelled(task)) {
        const exact = new Set(groups.flatMap((group) => group.files.map((file) => file.path)));
        const visual = visualDuplicateGroups(collected, files, 10, exact);
        setVisualGroups(visual);
        if (visual.length > 0) {
          pushLog("duplicate", `${visual.length} visually similar clusters`, "perceptual dHash");
          showToast(`+${visual.length} visually similar group${visual.length === 1 ? "" : "s"}`);
        }
        if (collected.length < images.length) {
          pushLog("duplicate", `${images.length - collected.length} images skipped`, "too large to compare visually");
        }
      }
    } catch (error) {
      pushLog("error", "Similarity pass failed", String(error));
    } finally {
      setHashProgress(null);
      endTask(task);
    }
  }, [beginTask, dupOptions, endTask, files, isCancelled, pushLog, root, showToast, tauri]);

  const selectAllExtras = useCallback(() => {
    const extras = visibleGroups.flatMap((group) => {
      const keepId = keepers[group.id] ?? pickKeeper(group, keeperStrategy).id;
      return group.files.filter((file) => file.id !== keepId).map((file) => file.id);
    });
    setPending(new Set(extras));
  }, [keeperStrategy, keepers, visibleGroups]);

  const keepOnePerFolder = useCallback(() => {
    const nextKeepers: Record<string, string> = { ...keepers };
    const nextPending = new Set(pending);
    for (const group of visibleGroups) {
      const sorted = [...group.files].sort((a, b) => a.folder.localeCompare(b.folder) || a.path.length - b.path.length);
      const keeper = sorted[0];
      if (!keeper) continue;
      nextKeepers[group.id] = keeper.id;
      for (const file of group.files) {
        if (file.id !== keeper.id) nextPending.add(file.id);
        else nextPending.delete(file.id);
      }
    }
    setKeepers(nextKeepers);
    setPending(nextPending);
    showToast("Keeping one copy per folder — review, then recycle");
  }, [keepers, pending, showToast, visibleGroups]);

  const handleDeleteDuplicates = useCallback(async () => {
    const targets = files.filter((f) => pending.has(f.id));
    if (targets.length === 0) return;
    const task = beginTask(`Recycling ${targets.length} files`);
    try {
      const snapshot = files;
      const bytes = targets.reduce((sum, f) => sum + f.size, 0);
      const journalId = `run-${Date.now()}`;
      beginJournal({
        id: journalId,
        kind: "duplicate",
        label: `Recycling ${targets.length} duplicates`,
        paths: targets.map((file) => file.path),
      });
      const outcome = await deleteDuplicates(targets.map((f) => f.path), bytes);
      closeJournal(journalId);
      setInterrupted(null);
      const paths = targets.map((f) => f.path);
      const undoId = pushUndo(outcome.undo, {
        // The desktop app hands the files to Windows; the demo keeps its own bin,
        // so Undo can really put them back there.
        reversible: !tauri,
        note: tauri ? "Those files are in the Recycle Bin — Windows restores them from there." : undefined,
      });
      if (outcome.undo) {
        rollbacks.current.set(outcome.undo.id, () => {
          setFiles(snapshot);
          setPending(new Set(targets.map((f) => f.id)));
        });
        reverters.current.set(outcome.undo.id, async () => {
          const restored = await restoreDeleted(paths);
          setFiles(snapshot);
          return {
            ok: restored.restored > 0,
            detail: `${restored.restored} file${restored.restored === 1 ? "" : "s"} back from the Recycle Bin`,
          };
        });
      }
      setFiles((prev) => prev.filter((f) => !pending.has(f.id)));
      setPending(new Set());
      setSelection((prev) => {
        const next = new Set(prev);
        for (const file of targets) next.delete(file.id);
        return next;
      });
      pushLog("duplicate", `Recycled ${outcome.deleted} duplicates`, `${humanBytes(outcome.freed)} reclaimed`, undoId);
      showToast(`Recycled ${outcome.deleted} files · ${humanBytes(outcome.freed)} freed`);
    } catch (error) {
      pushLog("error", "Delete failed", String(error));
      showToast("Could not recycle those files", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, files, pending, pushLog, pushUndo, showToast, tauri]);

  /* ---- v2.6: compare two folders ------------------------------------ */

  /** Reads both sides and judges them. Never mutates anything. */
  const handleCompare = useCallback(async () => {
    if (!compareLeft || !compareRight) return;
    if (sameRoot(compareLeft, compareRight)) {
      showToast("Pick two different folders to compare", "error");
      return;
    }
    const task = beginTask(`Comparing ${baseName(compareLeft)} and ${baseName(compareRight)}`);
    setCompareBusy(true);
    try {
      const [leftSide, rightSide] = await Promise.all([
        scanFolder(compareLeft, true, compareHashed),
        scanFolder(compareRight, true, compareHashed),
      ]);
      const report = compareFolders(leftSide.root, rightSide.root, leftSide.files, rightSide.files);
      setCompareReport(report);
      setComparePreview(null);
      pushLog(
        "duplicate",
        `Compared ${baseName(leftSide.root)} with ${baseName(rightSide.root)}`,
        report.headline,
      );
      showToast(report.headline);
    } catch (error) {
      pushLog("error", "Compare failed", String(error));
      showToast("Could not read one of those folders", "error");
    } finally {
      setCompareBusy(false);
      endTask(task);
    }
  }, [beginTask, compareHashed, compareLeft, compareRight, endTask, pushLog, showToast]);

  /** Keep one side: one plan, one confirm, one undo. */
  const handleCompareKeep = useCallback(
    (side: CompareSide) => {
      if (!compareReport) return;
      setComparePreview(buildComparePlan(compareReport, side));
    },
    [compareReport],
  );

  const applyComparePlan = useCallback(async () => {
    if (!comparePreview || comparePreview.removals.length === 0) {
      setComparePreview(null);
      return;
    }
    const plan = comparePreview;
    const targets = plan.removals;
    const paths = targets.map((file) => file.path);
    const task = beginTask(`Recycling ${targets.length} file${targets.length === 1 ? "" : "s"}`);
    try {
      const snapshot = files;
      const journalId = `run-${Date.now()}`;
      beginJournal({
        id: journalId,
        kind: "duplicate",
        label: `Keeping the ${plan.side} side — recycling ${targets.length} files`,
        paths,
      });
      const outcome = await deleteDuplicates(paths, plan.bytes);
      closeJournal(journalId);
      setInterrupted(null);
      const undoId = pushUndo(outcome.undo, {
        reversible: !tauri,
        note: tauri ? "Those files are in the Recycle Bin — Windows restores them from there." : undefined,
      });
      if (outcome.undo) {
        rollbacks.current.set(outcome.undo.id, () => {
          setFiles(snapshot);
          setCompareReport(compareReport);
        });
        reverters.current.set(outcome.undo.id, async () => {
          const restored = await restoreDeleted(paths);
          setFiles(snapshot);
          setCompareReport(compareReport);
          return {
            ok: restored.restored > 0,
            detail: `${restored.restored} file${restored.restored === 1 ? "" : "s"} back from the Recycle Bin`,
          };
        });
      }

      const removed = new Set(targets.map((file) => file.id));
      setFiles((prev) => prev.filter((file) => !removed.has(file.id)));
      // The plan is spent: drop the pairs it resolved so the screen stays honest.
      setCompareReport((prev) =>
        prev
          ? {
              ...prev,
              pairs: prev.pairs.filter((pair) => !removed.has(pair.left.id) && !removed.has(pair.right.id)),
              headline: `${outcome.deleted} file${outcome.deleted === 1 ? "" : "s"} recycled from the ${
                plan.side === "left" ? "right" : "left"
              } side.`,
            }
          : prev,
      );
      setComparePreview(null);
      pushLog(
        "duplicate",
        `Kept the ${plan.side} side`,
        `${outcome.deleted} files recycled · ${humanBytes(outcome.freed)} freed`,
        undoId,
      );
      showToast(`Recycled ${outcome.deleted} files — Ctrl+Z to undo`);
    } catch (error) {
      pushLog("error", "Compare delete failed", String(error));
      showToast("Could not recycle those files", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, comparePreview, compareReport, deleteDuplicates, endTask, files, pushLog, pushUndo, showToast, tauri]);

  const browseCompareSide = useCallback(
    async (side: CompareSide) => {
      const other = side === "left" ? compareRight : compareLeft;
      if (!tauri) {
        // No native picker in the browser demo, so stand in for it with the demo
        // tree: the button picks a folder instead of telling the user it cannot.
        const fallback = folders.find((folder) => !sameRoot(folder.path, other)) ?? folders[0];
        if (!fallback) {
          showToast("Nothing to pick yet — open a folder first", "error");
          return;
        }
        const clean = normalizeRoot(fallback.path);
        if (side === "left") setCompareLeft(clean);
        else setCompareRight(clean);
        setCompareReport(null);
        showToast(`Demo: ${side} is now ${clean} — the desktop app opens a folder dialog here.`);
        return;
      }

      const picked = await pickFolder(`Choose the ${side} folder to compare`);
      if (!picked) {
        // A cancel and a failed call look identical from here, so say what to do
        // rather than leaving the field unchanged and the button unexplained.
        showToast(`No ${side} folder chosen — pick one, or choose from the list`);
        return;
      }
      const clean = normalizeRoot(picked);
      if (side === "left") setCompareLeft(clean);
      else setCompareRight(clean);
      setCompareReport(null);
    },
    [compareLeft, compareRight, folders, showToast, tauri],
  );

  const handleRename = useCallback(async () => {
    const ready = renameRows.filter((r) => r.changed && !r.conflict && !r.error);
    if (ready.length === 0) return;
    const task = beginTask(`Renaming ${ready.length} files`);
    try {
      const snapshot = files;
      const outcome = await commitRename(renameRows, false);
      pushUndo(outcome.undo);
      if (outcome.undo) rollbacks.current.set(outcome.undo.id, () => setFiles(snapshot));
      const byId = new Map(ready.map((r) => [r.file.id, r.nextName]));
      setFiles((prev) =>
        prev.map((file) =>
          byId.has(file.id)
            ? { ...file, name: byId.get(file.id)!, path: file.path.replace(/[^\\]+$/, byId.get(file.id)!) }
            : file,
        ),
      );
      pushLog("rename", `Renamed ${outcome.renamed} files`, renameOptions.pattern, outcome.undo?.id);
      showToast(`Renamed ${outcome.renamed} files — Ctrl+Z to undo`);
    } catch (error) {
      pushLog("error", "Rename failed", String(error));
      showToast("Rename failed — a target name may exist", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, files, pushLog, pushUndo, renameOptions, renameRows, showToast]);

  const handleRenameFolders = useCallback(async () => {
    const ready = folderRows.filter((row) => row.changed && !row.conflict && !row.error);
    if (ready.length === 0) return;
    const task = beginTask(`Renaming ${ready.length} folder${ready.length === 1 ? "" : "s"}`);
    try {
      const parentOf = (path: string) => path.replace(/[\\/][^\\/]+$/, "");
      const pairs = ready.map((row) => ({ from: row.path, to: `${parentOf(row.path)}\\${row.nextName}` }));
      const outcome = await renameFolders(pairs, false);
      pushUndo(outcome.undo);

      const moved = new Map(pairs.map((pair) => [pair.from.toLowerCase(), pair.to]));
      const remap = (path: string) => {
        const direct = moved.get(path.toLowerCase());
        if (direct) return direct;
        for (const [from, to] of moved) {
          if (path.toLowerCase().startsWith(`${from}\\`)) return `${to}${path.slice(from.length)}`;
        }
        return path;
      };

      setFolders((prev) => prev.map((folder) => ({ ...folder, path: remap(folder.path), name: baseName(remap(folder.path)) })));
      setCustomFolders((prev) => prev.map((folder) => ({ ...folder, path: remap(folder.path), name: baseName(remap(folder.path)) })));
      setStyles((prev) => {
        const next: Record<string, FolderStyle> = {};
        for (const [path, style] of Object.entries(prev)) {
          const moved2 = remap(path);
          next[moved2] = { ...style, path: moved2, folder: baseName(moved2) };
        }
        return next;
      });
      setAppliedStyles((prev) => new Set([...prev].map(remap)));
      setFiles((prev) => prev.map((file) => ({ ...file, path: remap(file.path) })));
      setActiveFolder((prev) => remap(prev));

      pushLog(
        "rename",
        `Renamed ${outcome.renamed} folder${outcome.renamed === 1 ? "" : "s"}`,
        ready.map((r) => `${r.name} → ${r.nextName}`).join(" · "),
        outcome.undo?.id,
      );
      showToast(`Renamed ${outcome.renamed} folder${outcome.renamed === 1 ? "" : "s"} — Ctrl+Z to undo`);
      if (root) void scanInto(root, true);
    } catch (error) {
      pushLog("error", "Folder rename failed", String(error));
      showToast("Could not rename those folders — a name may already exist", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, folderRows, pushLog, pushUndo, root, scanInto, showToast]);

  const updateStyle = useCallback((folderPath: string, patch: Partial<FolderStyle>) => {
    setStyles((prev) => {
      const base = prev[folderPath] ?? {
        folder: baseName(folderPath),
        path: folderPath,
        glyph: "folder" as const,
        color: FOLDER_COLORS[0],
        tooltip: "",
        hideSystemFiles: true,
      };
      return { ...prev, [folderPath]: { ...base, ...patch, folder: base.folder, path: folderPath } };
    });
    setSteps(null);
  }, []);

  const applyStyleTo = useCallback(
    async (folderPath: string, style: FolderStyle, record = true) => {
      const previous = stylesRef.current[folderPath];
      const wasApplied = appliedStylesRef.current.has(folderPath);
      const outcome = await applyFolderStyle({ ...style, folder: baseName(folderPath), path: folderPath }, root.replace(/\\+$/, ""), false);
      setAppliedStyles((prev) => new Set(prev).add(folderPath));
      if (record) {
        const undoId = pushUndo(outcome.undo);
        if (undoId) registerStyleRevert(undoId, [{ folderPath, previous, wasApplied }]);
      }
      if (outcome.undo) rollbacks.current.set(outcome.undo.id, () => setSteps(null));
      return outcome;
    },
    [appliedStylesRef, pushUndo, registerStyleRevert, root, stylesRef],
  );

  const handleApplyStyle = useCallback(async () => {
    const style = styles[activeFolder];
    if (!style || !activeFolder) return;
    if (!root && !style.path) {
      showToast("Choose a folder first", "error");
      return;
    }
    const task = beginTask(`Styling ${baseName(activeFolder)}`);
    try {
      const outcome = await applyStyleTo(activeFolder, style);
      setSteps(outcome.steps);
      pushLog(
        "style",
        `Styled ${baseName(activeFolder)}`,
        outcome.steps.map((s) => s.command).join(" · "),
        outcome.undo?.id,
      );
      const failed = outcome.steps.filter((s) => !s.ok);
      if (failed.length > 0) {
        showToast(`${failed.length} step${failed.length === 1 ? "" : "s"} failed — see the steps below`, "error");
      } else {
        showToast(`${baseName(activeFolder)} has a new icon — press F5 in Explorer if it lingers`);
      }
    } catch (error) {
      pushLog("error", "Folder style failed", String(error));
      showToast(String(error), "error");
    } finally {
      endTask(task);
    }
  }, [activeFolder, applyStyleTo, beginTask, endTask, pushLog, root, showToast, styles]);

  const applyPresetToStyle = useCallback(
    (preset: StylePreset, folderPath = activeFolder) => {
      if (!folderPath) return;
      setStyles((prev) => {
        const base =
          prev[folderPath] ?? {
            folder: baseName(folderPath),
            path: folderPath,
            glyph: preset.glyph,
            color: preset.color,
            tooltip: "",
            hideSystemFiles: true,
          };
        return {
          ...prev,
          [folderPath]: { ...base, glyph: preset.glyph, color: preset.color, tooltip: preset.tooltip, path: folderPath },
        };
      });
      setSteps(null);
    },
    [activeFolder],
  );

  const handleAutoStyle = useCallback(async () => {
    const targets = allFolders.filter((folder) => !appliedStyles.has(folder.path));
    if (targets.length === 0) {
      showToast("Every folder already has a look");
      return;
    }
    const task = beginTask(`Auto-styling ${Math.min(targets.length, 24)} folders`, true);
    setAutoBusy(true);
    let done = 0;
    let failed = 0;
    const styled: { folderPath: string; previous?: FolderStyle; wasApplied: boolean }[] = [];
    try {
      for (const folder of targets.slice(0, 24)) {
        if (isCancelled(task)) break;
        // Read the folder rather than only counting its dominant extension:
        // a repo with a package.json is code even if the docs outnumber it.
        const read = readFolder(files, folder.path);
        const preset =
          STYLE_PRESETS.find((entry) => entry.id === read.presetId) ?? presetForKind("other");
        const style: FolderStyle = {
          folder: folder.name,
          path: folder.path,
          glyph: preset.glyph,
          color: preset.color,
          tooltip: preset.tooltip,
          hideSystemFiles: true,
        };
        try {
          const previous = stylesRef.current[folder.path];
          const wasApplied = appliedStylesRef.current.has(folder.path);
          await applyStyleTo(folder.path, style, false);
          styled.push({ folderPath: folder.path, previous, wasApplied });
          setStyles((prev) => ({ ...prev, [folder.path]: style }));
          setAppliedStyles((prev) => new Set(prev).add(folder.path));
          done += 1;
        } catch {
          failed += 1;
        }
      }
      const undoId =
        styled.length > 0
          ? pushUndo({
              id: uid("undo"),
              kind: "style",
              label: `Auto-styled ${styled.length} folder${styled.length === 1 ? "" : "s"}`,
              entries: styled.map((entry) => baseName(entry.folderPath)),
            })
          : undefined;
      if (undoId) registerStyleRevert(undoId, styled);
      pushLog("style", `Auto-styled ${done} folders`, failed ? `${failed} failed` : "by dominant file type", undoId);
      showToast(`Auto-styled ${done} folder${done === 1 ? "" : "s"}${failed ? ` · ${failed} failed` : ""}`);
    } finally {
      setAutoBusy(false);
      endTask(task);
    }
  }, [
    allFolders,
    appliedStyles,
    applyStyleTo,
    beginTask,
    endTask,
    files,
    isCancelled,
    pushLog,
    pushUndo,
    registerStyleRevert,
    showToast,
  ]);

  const handleResetStyle = useCallback(async () => {
    if (!activeFolder) return;
    const task = beginTask(`Restoring ${baseName(activeFolder)}`);
    try {
      const previous = stylesRef.current[activeFolder];
      const wasApplied = appliedStylesRef.current.has(activeFolder);
      const result = await resetFolderStyle(root.replace(/\\+$/, ""), baseName(activeFolder), activeFolder);
      const undoId = pushUndo({
        id: uid("undo"),
        kind: "style",
        label: `Removed the style from ${baseName(activeFolder)}`,
        entries: result.map((step) => step.command),
      });
      if (undoId) registerStyleRevert(undoId, [{ folderPath: activeFolder, previous, wasApplied }]);
      setSteps(result);
      setAppliedStyles((prev) => {
        const next = new Set(prev);
        next.delete(activeFolder);
        return next;
      });
      // Drop the draft too: after removing a style the folder is plain, and the
      // panel must not keep showing the look that is no longer on disk.
      setStyles((prev) => {
        const next = { ...prev };
        delete next[activeFolder];
        return next;
      });
      pushLog("style", `Removed style from ${baseName(activeFolder)}`, result.map((s) => s.command).join(" · "), undoId);
      showToast(`${baseName(activeFolder)} restored to the default folder look`);
    } catch (error) {
      pushLog("error", "Reset failed", String(error));
      showToast("Could not remove the style", "error");
    } finally {
      endTask(task);
    }
  }, [activeFolder, beginTask, endTask, pushLog, pushUndo, registerStyleRevert, root, showToast]);

  /**
   * Removes the style from every folder that carries one.
   *
   * A style is a file on disk (`desktop.ini` plus an `.ico`), so "removing it in
   * the app" has to mean deleting those files. This walks the folders that are
   * actually styled, restores each one, and keeps a single undo entry that puts
   * the previous looks back — not one entry per folder.
   */
  const handleRemoveAllStyles = useCallback(async () => {
    const styledFolders = allFolders.filter((folder) => appliedStyles.has(folder.path));
    if (styledFolders.length === 0) {
      showToast("No folder styles to remove");
      return;
    }
    const task = beginTask(`Restoring ${styledFolders.length} folders`);
    setBulkRemoving(true);
    const entries: { folderPath: string; previous?: FolderStyle; wasApplied: boolean }[] = [];
    const commands: string[] = [];
    let done = 0;
    let failed = 0;
    try {
      for (const folder of styledFolders) {
        if (isCancelled(task)) break;
        const previous = stylesRef.current[folder.path];
        try {
          const result = await resetFolderStyle(root.replace(/\\+$/, ""), baseName(folder.path), folder.path);
          commands.push(...result.map((step) => step.command));
          entries.push({ folderPath: folder.path, previous, wasApplied: true });
          setStyles((prev) => {
            const next = { ...prev };
            delete next[folder.path];
            return next;
          });
          setAppliedStyles((prev) => {
            const next = new Set(prev);
            next.delete(folder.path);
            return next;
          });
          done += 1;
        } catch {
          failed += 1;
        }
      }
      if (entries.length > 0) {
        const undoId = pushUndo({
          id: uid("undo"),
          kind: "style",
          label: `Removed the style from ${entries.length} folder${entries.length === 1 ? "" : "s"}`,
          entries: entries.map((entry) => baseName(entry.folderPath)),
        });
        if (undoId) registerStyleRevert(undoId, entries);
        pushLog(
          "style",
          `Removed styles from ${done} folder${done === 1 ? "" : "s"}`,
          failed ? `${failed} failed` : commands.slice(0, 3).join(" · "),
          undoId,
        );
      }
      setSteps(null);
      showToast(
        `Removed the style from ${done} folder${done === 1 ? "" : "s"}${failed ? ` · ${failed} failed` : ""}`,
        failed ? "error" : "ok",
      );
    } finally {
      setBulkRemoving(false);
      endTask(task);
    }
  }, [
    allFolders,
    appliedStyles,
    beginTask,
    endTask,
    isCancelled,
    pushLog,
    pushUndo,
    registerStyleRevert,
    root,
    showToast,
  ]);

  const handleRefreshShell = useCallback(async () => {
    const step = await refreshShell();
    showToast(step.detail, step.ok ? "ok" : "error");
  }, [showToast]);

  const handleUndo = useCallback(
    async (record?: UndoRecord) => {
      const target = record ?? [...actions].reverse().find((action) => !action.undone);
      if (!target) {
        showToast("Nothing to undo yet");
        return;
      }
      if (target.undone) {
        showToast("That action has already been undone");
        return;
      }
      if (target.reversible === false) {
        showToast(target.note ?? "That one cannot be undone automatically", "error");
        return;
      }
      const task = beginTask(`Undoing: ${target.label}`);
      try {
        const ops = target.ops ?? [];
        const reverter = reverters.current.get(target.id);
        let ok = false;
        let detail = "";

        if (reverter) {
          const result = await reverter();
          ok = result.ok;
          detail = result.detail;
        } else if (ops.length > 0) {
          // Undo walks the record backwards: a folder moved out of a folder that
          // this same action moved must come back before its parent does.
          const outcome = await revertFiles([...ops].reverse());
          ok = outcome.reverted > 0;
          detail = `${outcome.reverted} path${outcome.reverted === 1 ? "" : "s"} restored`;
        } else {
          ok = true;
          detail = "Nothing on disk to move";
        }

        rollbacks.current.get(target.id)?.();
        rollbacks.current.delete(target.id);
        reverters.current.delete(target.id);
        setActions((prev) => prev.map((action) => (action.id === target.id ? { ...action, undone: true } : action)));
        setLastRun(null);

        // Buckets this run created do not belong on disk once its files are back.
        const created = undoCreated.current.get(target.id) ?? [];
        if (ok && created.length > 0) await pruneEmptyFolders(root, created);
        undoCreated.current.delete(target.id);
        if (ok && (ops.length > 0 || reverter)) await scanInto(root, true);

        pushLog("undo", `Undid: ${target.label}`, detail || undefined, target.id);
        showToast(ok ? `Undone — ${target.label}` : `Could not undo — ${target.label}`, ok ? "ok" : "error");
      } catch (error) {
        pushLog("error", "Undo failed", String(error));
        showToast("Undo failed — see History", "error");
      } finally {
        endTask(task);
      }
    },
    [actions, beginTask, endTask, pushLog, root, scanInto, showToast],
  );

  const exportPlan = useCallback(async () => {
    const rows = [
      ["file", "size_bytes", "source", "target_folder", "target_path"],
      ...items.map((i) => [i.file.name, String(i.file.size), i.file.path, i.targetFolder, i.targetPath]),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const saved = await saveTextFile(`arrangeit-plan-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    if (saved) showToast("Plan exported");
  }, [items, showToast]);

  const exportRename = useCallback(async () => {
    const rows =
      renameMode === "folders"
        ? [["current", "proposed", "conflict"], ...folderRows.map((r) => [r.name, r.nextName, String(r.conflict || Boolean(r.error))])]
        : [["current", "proposed", "conflict"], ...renameRows.map((r) => [r.file.name, r.nextName, String(r.conflict)])];
    const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const saved = await saveTextFile(`arrangeit-rename-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    if (saved) showToast("Rename plan exported");
  }, [folderRows, renameMode, renameRows, showToast]);

  const exportDuplicateReport = useCallback(async () => {
    const rows = [
      ["group", "match", "confidence", "files", "size_bytes", "reclaimable_bytes", "keeper", "path"],
      ...visibleGroups.flatMap((group) => {
        const keeper = keepers[group.id] ?? pickKeeper(group, keeperStrategy).id;
        return group.files.map((file) => [
          group.id,
          group.match,
          String(group.confidence),
          String(group.files.length),
          String(file.size),
          String(group.reclaimable),
          file.id === keeper ? "yes" : "no",
          file.path,
        ]);
      }),
    ];
    const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const saved = await saveTextFile(`arrangeit-duplicates-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    if (saved) showToast("Duplicate report exported");
  }, [keeperStrategy, keepers, showToast, visibleGroups]);

  const showInsightFiles = useCallback(
    (insight: Insight) => {
      const ids = insight.files ?? [];
      if (ids.length === 0) {
        showToast("Nothing to show for this one");
        return;
      }
      setSelection(new Set(ids));
      setActiveId(ids[0]);
      setScope("selected");
      showToast(
        ids.length === 1
          ? `Selected ${files.find((file) => file.id === ids[0])?.name ?? "1 file"}`
          : `Selected ${ids.length} files — they are highlighted in the list`,
      );
    },
    [files, showToast],
  );

  const handleInsight = useCallback(
    async (insight: Insight) => {
      if (insight.target === "files") {
        showInsightFiles(insight);
        return;
      }
      if (insight.target === "duplicates") {
        setView("duplicates");
        if (!scanned) {
          setPlanBusy(insight.id);
          await runDuplicateScan();
          setPlanBusy(null);
        }
        return;
      }
      if (insight.target === "arrange") {
        if (insight.rule) setRule((prev) => ({ ...prev, ...insight.rule, dryRun: true }));
        setScope("all");
        setView("arrange");
        showToast("Plan ready — review it, then run the dry run");
        return;
      }
      setView("styles");
      setPlanBusy(insight.id);
      try {
        if (insight.preset && insight.folder) {
          const folder = allFolders.find((item) => item.name === insight.folder || item.path === insight.folder);
          if (folder) {
            applyPresetToStyle(insight.preset, folder.path);
            setActiveFolder(folder.path);
            const style: FolderStyle = {
              folder: folder.name,
              path: folder.path,
              glyph: insight.preset.glyph,
              color: insight.preset.color,
              tooltip: insight.preset.tooltip,
              hideSystemFiles: true,
            };
            if (root) {
              await applyStyleTo(folder.path, style);
              setStyles((prev) => ({ ...prev, [folder.path]: style }));
              showToast(`${folder.name} styled as ${insight.preset.label}`);
            }
          }
        } else {
          await handleAutoStyle();
        }
      } catch (error) {
        pushLog("error", "Styling failed", String(error));
        showToast("Could not style that folder", "error");
      } finally {
        setPlanBusy(null);
      }
    },
    [allFolders, applyPresetToStyle, applyStyleTo, handleAutoStyle, pushLog, root, runDuplicateScan, scanned, showInsightFiles, showToast],
  );

  /* ---------------- v2.5: empties, templates, insights ---------------- */

  /** "Keep" — the folder is deliberate; stop suggesting it. */
  const keepEmptyFolders = useCallback(
    (rels: string[]) => {
      if (rels.length === 0) return;
      const current = settingsRef.current;
      const keep = [...new Set([...current.empty.keep, ...rels])];
      applySettings({ ...current, empty: { ...current.empty, keep } });
      pushLog("style", `Kept ${rels.length} empty folder${rels.length === 1 ? "" : "s"}`, rels.join(", "));
      showToast(`${rels.length} folder${rels.length === 1 ? "" : "s"} kept — they will not be suggested again`);
    },
    [applySettings, pushLog, showToast],
  );

  /** "Remove" — one plan, one History row, Recycle Bin on Windows. */
  const removeEmptyFolders = useCallback(
    async (rels: string[]) => {
      if (rels.length === 0 || !root) return;
      const task = beginTask(`Removing ${rels.length} empty folder${rels.length === 1 ? "" : "s"}`);
      try {
        const outcome = await pruneEmptyFolders(root, rels);
        if (outcome.removed.length > 0) {
          const undoId = pushUndo({
            id: uid("undo"),
            kind: "arrange",
            label: `Removed ${outcome.removed.length} empty folder${outcome.removed.length === 1 ? "" : "s"}`,
            entries: outcome.removed.map((rel) => `${rel}  →  Recycle Bin`),
            reversible: !tauri,
            note: tauri ? "The folders are in the Recycle Bin — Windows restores them from there." : undefined,
          });
          if (undoId && !tauri) {
            reverters.current.set(undoId, async () => {
              const back = await restoreFolders(root, outcome.removed);
              // The folder list is what the tree is drawn from, so it has to be
              // re-read — an undo that restores the disk but not the view is not
              // an undo.
              await scanInto(root, true);
              return { ok: back.restored.length > 0, detail: `Restored ${back.restored.length} folder${back.restored.length === 1 ? "" : "s"}` };
            });
          }
          pushLog("arrange", `Removed ${outcome.removed.length} empty folder${outcome.removed.length === 1 ? "" : "s"}`, outcome.removed.join(", "), undoId);
          showToast(
            tauri
              ? `${outcome.removed.length} folder${outcome.removed.length === 1 ? "" : "s"} in the Recycle Bin`
              : `${outcome.removed.length} folder${outcome.removed.length === 1 ? "" : "s"} removed — Ctrl+Z to undo`,
          );
        }
        if (outcome.kept.length > 0) {
          pushLog("style", `${outcome.kept.length} folder${outcome.kept.length === 1 ? "" : "s"} were not empty after all`, outcome.kept.join(", "));
        }
        await scanInto(root, true);
      } catch (error) {
        pushLog("error", "Empty folders were not removed", String(error));
        showToast("Could not remove those folders", "error");
      } finally {
        endTask(task);
      }
    },
    [beginTask, endTask, pushLog, pushUndo, root, scanInto, showToast, tauri],
  );

  /** "Learn from this folder" — read the shape that is already here. */
  const learnFromThisFolder = useCallback(() => {
    if (!root) {
      showToast("Choose a folder first", "error");
      return;
    }
    const all = [...tree.nodes.values()].map((node) => node.rel).filter(Boolean);
    // A shape lives in the nesting. Flat folder names are a list, not a template,
    // and the house's own root/areas are our structure — never learned back.
    let paths = all.filter((path) => path.includes("/"));
    if (housePlan.houseExists) {
      const rootRel = housePlan.rootRel.toLowerCase();
      const areas = new Set(housePlan.areas.map((area) => area.name.toLowerCase()));
      paths = paths
        .map((path) => path.split("/"))
        .filter((parts) => parts[0].toLowerCase() === rootRel)
        .map((parts) => (areas.has((parts[1] ?? "").toLowerCase()) ? parts.slice(2) : parts.slice(1)))
        .filter((parts) => parts.length > 0)
        .map((parts) => parts.join("/"));
    }
    if (paths.length < 4) paths = all;
    if (paths.length < 3) {
      showToast("Not enough folders here to learn a structure yet", "error");
      return;
    }
    const learned = rememberTemplate(paths, baseName(root) || "This folder");
    if (!learned) {
      // Honest refusal, with the reason: a flat folder has no shape to read.
      setSettingsNotice(
        `No structure to learn here — these ${paths.length} folders sit on one level. Learn from a folder that is already nested, or build the house first and learn from that.`,
      );
      showToast("These folders are all on one level — nothing to learn yet", "error");
      return;
    }
    pushLog(
      "arrange",
      `Learned ${describeTemplate(learned)}`,
      `${Math.round(learned.confidence * 100)}% of ${learned.sampleCount} folders · offered, never applied`,
    );
    setSettingsNotice(
      `Learned “${learned.name}” — ${describeTemplate(learned)} · ${Math.round(learned.confidence * 100)} % of ${learned.sampleCount} folders.`,
    );
    showToast(`Structure learned — ${Math.round(learned.confidence * 100)}% match`);
  }, [housePlan.areas, housePlan.houseExists, housePlan.rootRel, pushLog, rememberTemplate, root, showToast, tree]);

  const [templatePlan, setTemplatePlan] = useState<TemplatePlanView | null>(null);
  /** The moves behind the preview, kept so apply and preview cannot drift. */
  const templateItems = useRef<ArrangeItem[] | null>(null);

  /** Builds the preview for a learned template — no disk access, nothing moved. */
  const previewTemplate = useCallback(
    (template: StructureTemplate) => {
      const applied = applyTemplate(files, template);
      const houseRoot = shapedHouse.houseExists ? shapedHouse.rootRel : undefined;
      const items: ArrangeItem[] = [];
      const created = new Map<string, number>();
      const path = (folder: string) =>
        houseRoot === undefined ? folder : housePathFor(folder, houseRoot, houseShape);

      for (const [id, folder] of applied.folders) {
        const file = files.find((entry) => entry.id === id);
        if (!file) continue;
        const targetFolder = path(folder);
        const targetPath = `${root}\\${targetFolder.replace(/\//g, "\\")}\\${file.name}`;
        if (targetPath.toLowerCase() === file.path.toLowerCase()) continue;
        items.push({ file, targetFolder, targetPath, status: "ok" });
        for (const parent of folderParents(targetFolder)) {
          created.set(parent, (created.get(parent) ?? 0) + 1);
        }
      }

      const create = [...created.entries()]
        .filter(([folder]) => !tree.nodes.has(folder.toLowerCase()))
        .map(([folder, count]) => ({ folder, files: count }))
        .sort((a, b) => a.folder.localeCompare(b.folder));

      const wanted = template.levels.length > 0 ? [describeTemplate(template).split(" → ").join("/")] : [];
      const skipped = wanted
        .filter((folder) => !create.some((entry) => entry.folder.toLowerCase().endsWith(folder.toLowerCase())))
        .map((folder) => ({ folder, reason: "nothing lands in it or below it" }));

      setTemplatePlan({
        template,
        create,
        skipped,
        moves: items.length,
        unmatched: files.length - applied.folders.size,
        houseRoot,
      });
      // Kept for the apply step, so the preview and the action never disagree.
      templateItems.current = items;
    },
    [files, houseShape, shapedHouse.houseExists, shapedHouse.rootRel, root, tree],
  );

  const applyTemplatePlan = useCallback(async () => {
    const items = templateItems.current;
    if (!items || items.length === 0) return;
    const task = beginTask("Applying learned template");
    try {
      const outcome = await executeArrange(items, "move", rule.dryRun, root);
      const undoId = pushUndo(outcome.undo);
      if (outcome.undo) rollbacks.current.set(outcome.undo.id, () => setFiles(files));
      pushLog(
        "arrange",
        `${rule.dryRun ? "Dry run: " : ""}${outcome.performed} files → learned template`,
        items.map((item) => `${item.file.name} → ${item.targetFolder}`).join(", "),
        undoId,
      );
      if (!rule.dryRun) {
        setFiles((prev) =>
          prev.map((file) => {
            const plan = items.find((item) => item.file.id === file.id);
            return plan ? { ...file, folder: plan.targetFolder, path: plan.targetPath } : file;
          }),
        );
        await scanInto(root, true);
        showToast(`Moved ${outcome.performed} files — Ctrl+Z to undo`);
      } else {
        showToast(`Dry run — ${items.length} files would move`);
      }
      setTemplatePlan(null);
    } catch (error) {
      pushLog("error", "Template could not be applied", String(error));
      showToast("Template failed — see History", "error");
    } finally {
      endTask(task);
    }
  }, [beginTask, endTask, files, pushLog, pushUndo, root, rule.dryRun, scanInto, showToast]);

  /* ---- v2.8: Rules -------------------------------------------------- */

  // The rule book, and the folder-watching that goes with it. Nothing here runs on
  // its own: a check is always a read, and filing always goes through the same
  // executeArrange the Arrange tab uses — so a rule's run is one undo like any other.
  const [rules, setRules] = useState<AutoRule[]>(() => readRules());
  const [autoMode, setAutoMode] = useState<AutoMode>(() => readAutoMode());
  const [rulePreview, setRulePreview] = useState<RuleEvaluation | null>(null);
  const [rulePreviewAt, setRulePreviewAt] = useState<string | null>(null);
  const [rulesChecking, setRulesChecking] = useState(false);

  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  useEffect(() => {
    writeRules(rules);
  }, [rules]);

  useEffect(() => {
    writeAutoMode(autoMode);
  }, [autoMode]);

  /** Reads every watched folder and asks the rule book what it would do. Read-only. */
  const checkRules = useCallback(
    async (silent = false): Promise<RuleEvaluation | null> => {
      const book = rulesRef.current;
      const watched = [...new Set(book.filter((rule) => rule.enabled).flatMap((rule) => rule.watch))];
      if (watched.length === 0) {
        setRulePreview(null);
        setRulePreviewAt(null);
        if (!silent) showToast("No folder is being watched yet — add one to a rule");
        return null;
      }
      setRulesChecking(true);
      const task = beginTask("Checking rule folders", true);
      try {
        const scanned = await Promise.all(
          watched.map(async (folder) => {
            const deep = book.some(
              (rule) => rule.enabled && rule.subfolders && rule.watch.includes(folder),
            );
            try {
              const result = await scanFolder(folder, deep, false);
              return result.files;
            } catch {
              // A watched folder can be a disconnected drive; the rest still counts.
              return [] as never[];
            }
          }),
        );
        const seen = new Set<string>();
        const found = scanned.flat().filter((file) => {
          const key = file.path.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const evaluation = evaluateRules(book, found, Date.now());
        setRulePreview(evaluation);
        setRulePreviewAt(new Date().toISOString());
        if (!silent) {
          showToast(
            evaluation.matches.length === 0
              ? "Nothing to file — rules are up to date"
              : `${evaluation.matches.length} file${evaluation.matches.length === 1 ? "" : "s"} ready to file`,
          );
        }
        return evaluation;
      } catch (error) {
        pushLog("error", "Rules could not be checked", String(error));
        if (!silent) showToast("Could not read the watched folders", "error");
        return null;
      } finally {
        endTask(task);
        setRulesChecking(false);
      }
    },
    [beginTask, endTask, pushLog, showToast],
  );

  /** Files a set of matches: one call per destination, each with its own undo. */
  const runRules = useCallback(
    async (matches: RuleMatch[], label = "Rules") => {
      if (matches.length === 0) return;
      const batch = groupRuleMatches(matches);
      const task = beginTask(`Filing with ${label}`, true);
      try {
        let filed = 0;
        let skipped = 0;
        let failed = 0;
        let renamedCount = 0;
        const lines: string[] = [];
        const filedByRule = new Map<string, number>();

        for (const job of batch.jobs) {
          let items = job.items;
          if (job.conflict === "skip") {
            // "Skip it" means the file already in place wins — checked against the
            // disk, not against the plan, so a run never guesses.
            const answers = await pathsExist(items.map((item) => item.targetPath));
            const kept = items.filter((_, index) => !answers[index]);
            skipped += items.length - kept.length;
            items = kept;
          }
          if (items.length === 0) continue;

          // A rule that renames does it in place first, then moves: the move command
          // takes the name it is given, so the renamed file arrives renamed. Both
          // steps are recorded as one History entry with one undo.
          const renameOps: UndoOp[] = [];
          if (job.renames.size > 0) {
            const wanted = items.map((item) => job.renames.get(item.file.path.toLowerCase()) ?? item.file.name);
            const settled = uniquifyNames(wanted);
            const rows: RenameRow[] = [];
            for (let index = 0; index < items.length; index += 1) {
              if (settled[index] === items[index].file.name) continue;
              rows.push({ file: items[index].file, nextName: settled[index], changed: true, conflict: false });
            }
            if (rows.length > 0) {
              await commitRename(rows, false);
              // A rename can still be refused by the disk; anything that did not
              // happen keeps its own name and moves anyway.
              const landed = await pathsExist(
                rows.map((row) => `${row.file.path.replace(/[^\\]+$/, "")}${row.nextName}`),
              );
              const renamed = new Map<string, { name: string; path: string }>();
              rows.forEach((row, index) => {
                if (!landed[index]) return;
                const parent = row.file.path.replace(/[^\\]+$/, "");
                renamed.set(row.file.path.toLowerCase(), { name: row.nextName, path: `${parent}${row.nextName}` });
                renameOps.push({ from: row.file.path, to: `${parent}${row.nextName}` });
              });
              items = items.map((item) => {
                const change = renamed.get(item.file.path.toLowerCase());
                if (!change) return item;
                return {
                  ...item,
                  file: { ...item.file, name: change.name, path: change.path },
                  targetPath: `${item.targetPath.replace(/[^\\]+$/, "")}${change.name}`,
                };
              });
              renamedCount += renamed.size;
            }
          }

          const outcome = await executeArrange(items, "move", false, job.root);
          filed += outcome.performed;
          failed += outcome.failures;
          lines.push(...outcome.entries);
          for (const item of items) {
            const ruleId = matches.find((match) => match.file.path === item.file.path)?.rule.id;
            if (ruleId) filedByRule.set(ruleId, (filedByRule.get(ruleId) ?? 0) + 1);
          }

          const moveOps = outcome.undo?.ops ?? [];
          if (renameOps.length === 0) {
            pushUndo(outcome.undo, {
              label: `${outcome.performed} file${outcome.performed === 1 ? "" : "s"} filed by ${job.label}`,
            });
          } else if (outcome.performed > 0) {
            // One record for the whole job: moves first, then the renames that fed
            // them, so undo walks back out in the order it came in.
            const entries = [
              ...outcome.entries,
              ...renameOps.map((op) => `${op.from.replace(/^.*\\/, "")}  →  ${op.to.replace(/^.*\\/, "")}`),
            ];
            const record: UndoRecord = {
              id: uid("undo"),
              at: new Date().toISOString(),
              kind: "arrange",
              label: `Filed ${outcome.performed} file${outcome.performed === 1 ? "" : "s"} with ${job.label}`,
              entries,
              ops: [...moveOps, ...renameOps],
            };
            const undoId = pushUndo(record);
            if (undoId) {
              reverters.current.set(undoId, async () => {
                const result = await revertFiles([...moveOps, ...renameOps]);
                return {
                  ok: result.reverted > 0,
                  detail: `${result.reverted} path${result.reverted === 1 ? "" : "s"} put back`,
                };
              });
            }
          }
        }

        if (batch.recycled.length > 0) {
          const paths = batch.recycled.map((match) => match.file.path);
          const bytes = batch.recycled.reduce((sum, match) => sum + match.file.size, 0);
          const outcome = await deleteDuplicates(paths, bytes);
          filed += outcome.deleted;
          pushUndo(outcome.undo, {
            reversible: !tauri,
            label: `${outcome.deleted} file${outcome.deleted === 1 ? "" : "s"} recycled by a rule`,
            note: tauri ? "Those files are in the Recycle Bin — Windows restores them from there." : undefined,
          });
          if (outcome.undo) {
            reverters.current.set(outcome.undo.id, async () => {
              const restored = await restoreDeleted(paths);
              return {
                ok: restored.restored > 0,
                detail: `${restored.restored} file${restored.restored === 1 ? "" : "s"} back from the Recycle Bin`,
              };
            });
          }
          lines.push(`Recycled: ${paths.join(", ")}`);
        }

        for (const entry of batch.refused) {
          failed += 1;
          lines.push(entry.reason);
        }

        const at = new Date().toISOString();
        if (filedByRule.size > 0) {
          setRules((prev) =>
            prev.map((rule) => {
              const count = filedByRule.get(rule.id);
              return count
                ? { ...rule, lastRun: at, filed: (rule.filed ?? 0) + count }
                : rule;
            }),
          );
        }

        const summary = [
          filed > 0 ? `${filed} filed` : "",
          renamedCount > 0 ? `${renamedCount} renamed` : "",
          skipped > 0 ? `${skipped} skipped (name taken)` : "",
          failed > 0 ? `${failed} could not be filed` : "",
        ]
          .filter(Boolean)
          .join(" · ");

        if (filed > 0) {
          pushLog("arrange", `${label}: ${summary}`, lines.join(", "));
          showToast(`${label}: ${summary} — Ctrl+Z to undo`);
          await scanInto(root, true);
        } else {
          pushLog(skipped > 0 || failed > 0 ? "error" : "arrange", `${label}: nothing filed`, lines.join(", "));
          showToast(summary || "Nothing to file", skipped > 0 || failed > 0 ? "error" : "ok");
        }
        setRulePreview(null);
        setRulePreviewAt(null);
      } catch (error) {
        pushLog("error", "A rule could not finish", String(error));
        showToast("Filing failed — see History", "error");
      } finally {
        endTask(task);
      }
    },
    [
      beginTask,
      commitRename,
      deleteDuplicates,
      endTask,
      pushLog,
      pushUndo,
      restoreDeleted,
      revertFiles,
      root,
      scanInto,
      showToast,
      tauri,
    ],
  );

  // What the user keeps doing by hand becomes an offer, never an action.
  const ruleSuggestions = useMemo(() => rulesFromHistory(actions, root, rules), [actions, root, rules]);

  const adoptSuggestion = useCallback(
    (suggestion: ReturnType<typeof rulesFromHistory>[number]) => {
      setRules((prev) => [...prev, suggestion.rule]);
      showToast(`Rule added: ${suggestion.rule.name}`);
    },
    [showToast],
  );

  // Auto mode: the same check-then-file loop, on a timer, only while this window is
  // open. The handlers live in a ref so the timer is not rebuilt on every render.
  const rulesApi = useRef({ check: checkRules, run: runRules });
  rulesApi.current = { check: checkRules, run: runRules };

  useEffect(() => {
    if (!autoMode.on) return;
    let alive = true;
    let running = false;
    const tick = async () => {
      if (running || !alive) return;
      running = true;
      try {
        const evaluation = await rulesApi.current.check(true);
        if (alive && evaluation && evaluation.matches.length > 0) {
          await rulesApi.current.run(evaluation.matches, "Auto mode");
        }
      } finally {
        running = false;
      }
    };
    const timer = window.setInterval(() => void tick(), autoMode.every * 1000);
    void tick();
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [autoMode.every, autoMode.on]);

  // A rule that was just saved or switched on should show its matches immediately.
  useEffect(() => {
    if (rules.length === 0) return;
    const timer = window.setTimeout(() => void checkRules(true), 450);
    return () => window.clearTimeout(timer);
  }, [checkRules, rules]);

  const removeTemplate = useCallback(
    (id: string) => {
      const current = settingsRef.current;
      applySettings({ ...current, templates: current.templates.filter((template) => template.id !== id) });
      showToast("Template forgotten");
    },
    [applySettings, showToast],
  );

  const dismissInsight = useCallback(
    (insight: Insight) => {
      const current = settingsRef.current;
      const until = new Date(Date.now() + 14 * 86_400_000).toISOString();
      applySettings({
        ...current,
        insights: { ...current.insights, dismissed: { ...current.insights.dismissed, [insight.id]: until } },
      });
      showToast("Hidden for two weeks — Settings → Insights brings it back");
    },
    [applySettings, showToast],
  );

  /** A button on an insight opens a tool. It never moves anything by itself. */
  const handleInsightAction = useCallback(
    (insight: Insight, action: InsightAction) => {
      const params = action.params ?? {};
      switch (action.tool) {
        case "empty":
          if (Array.isArray(params.keep) && params.keep.length > 0) {
            keepEmptyFolders(params.keep as string[]);
            return;
          }
          setEmptyReviewOpen(true);
          return;
        case "protect":
          setView("settings");
          setSettingsNotice("Protections live here — remove one and ArrangeIt can arrange that folder again.");
          return;
        case "learn": {
          const template = settings.templates.find((item) => item.name === params.name) ?? settings.templates[0];
          if (template) previewTemplate(template);
          else setView("settings");
          return;
        }
        case "files":
          if (Array.isArray(params.ids)) {
            const ids = params.ids as string[];
            setSelection(new Set(ids));
            setActiveId(ids[0] ?? null);
            showToast(`${ids.length} file${ids.length === 1 ? "" : "s"} selected`);
            return;
          }
          showInsightFiles(insight);
          return;
        case "rename":
          if (Array.isArray(params.ids)) setSelection(new Set(params.ids as string[]));
          setView("rename");
          return;
        case "duplicates":
          setView("duplicates");
          return;
        case "styles":
          setView("styles");
          return;
        case "arrange":
        default:
          if (Array.isArray(params.ids)) setSelection(new Set(params.ids as string[]));
          if (insight.rule) setRule((prev) => ({ ...prev, ...insight.rule, dryRun: true }));
          setView("arrange");
          showToast("Plan ready — review it, then run it");
          return;
      }
    },
    [keepEmptyFolders, previewTemplate, setRule, settings.templates, showInsightFiles, showToast],
  );

  const exportLearned = useCallback(async () => {
    const json = exportAll(settingsRef.current);
    const saved = await saveTextFile(`arrangeit-learned-${new Date().toISOString().slice(0, 10)}.json`, json);
    if (saved) showToast("Learned data exported");
  }, [showToast]);

  const importLearned = useCallback(
    (json: string) => {
      const result = importAll(json);
      if (!result.ok) {
        showToast(result.error ?? "That file is not an ArrangeIt export", "error");
        return;
      }
      const next = readSettings();
      settingsRef.current = next;
      setSettings(next);
      if (result.rules !== undefined) {
        // The file carried rules: they are already in storage, so the tab and the
        // timer pick them up from there.
        setRules(readRules());
        setRulePreview(null);
      }
      const message = `Imported · ${next.protection.entries.length} protections, ${next.templates.length} templates, ${next.empty.keep.length} kept folders${result.rules ? `, ${result.rules} rules` : ""}`;
      setSettingsNotice(message);
      showToast("Learned data imported");
      pushLog("style", "Imported learned data", message);
    },
    [pushLog, showToast],
  );

  const resetLearning = useCallback(
    (dropProtections: boolean) => {
      const next = resetLearned(settingsRef.current, dropProtections);
      applySettings(next);
      showToast(dropProtections ? "Everything reset" : "Habits and templates forgotten");
    },
    [applySettings, showToast],
  );

  /* ---------------- command palette ---------------- */

  const commands: Command[] = useMemo(() => {
    const list: Command[] = VIEWS.map((item) => ({
      id: `view-${item.id}`,
      label: `Go to ${item.label}`,
      desc: `${TABS.find((t) => t.id === item.tab)?.label ?? ""} · ${item.hint}`,
      group: "Navigate",
      icon: item.icon,
      run: () => setView(item.id),
    }));

    list.push(
      { id: "pick", label: "Choose a folder…", group: "Folder", icon: "folder", keys: "Ctrl+O", run: () => void chooseFolder() },
      { id: "rescan", label: "Rescan current folder", group: "Folder", icon: "refresh", keys: "F5", run: runScan },
      { id: "add-folder", label: "Style any folder…", group: "Folder", icon: "plus", run: () => void addStyleFolder() },
      { id: "auto", label: "Auto-style every folder", group: "Folder", icon: "sparkles", run: () => void handleAutoStyle() },
      { id: "unstyle", label: "Remove every folder style", group: "Folder", icon: "trash", run: () => void handleRemoveAllStyles() },
      { id: "dups", label: "Find duplicates", group: "Actions", icon: "duplicate", run: () => void runDuplicateScan() },
      { id: "dups-keep", label: "Keep one copy per folder", group: "Actions", icon: "duplicate", run: keepOnePerFolder },
      { id: "dry", label: rule.dryRun ? "Turn off dry run" : "Turn on dry run", group: "Actions", icon: "sliders", run: () => setRule({ ...rule, dryRun: !rule.dryRun }) },
      { id: "apply", label: "Run the arrange plan", group: "Actions", icon: "sort", keys: "Enter", run: () => void handleArrange() },
      { id: "undo", label: "Undo last change", group: "Actions", icon: "undo", keys: "Ctrl+Z", run: () => void handleUndo() },
      { id: "csv", label: "Export plan as CSV", group: "Actions", icon: "download", run: () => void exportPlan() },
      { id: "search", label: "Search files", group: "Actions", icon: "search", keys: "/", run: () => document.getElementById("file-search")?.focus() },
      {
        id: "fold-house",
        label:
          shapedHouse.moves.length > 0
            ? `Fold ${shapedHouse.before} folders into ${shapedHouse.rootRel || "the areas at the top"}`
            : `Open the house (${shapedHouse.rootRel || "areas"})`,
        desc:
          shapedHouse.moves.length > 0
            ? `${shapedHouse.areas.length} areas · ${HOUSE_SHAPES.find((shape) => shape.id === houseShape)?.label.toLowerCase() ?? "one root"}`
            : "Everything at the top already lives in the house",
        group: "Actions",
        icon: "layers",
        run: () => {
          setView("arrange");
          if (shapedHouse.moves.length > 0) void handleFoldHouse();
        },
      },
      {
        id: "folders-similar",
        label: folderStrategy === "similar" ? "Stop grouping folders" : "Group folders by similar name",
        desc: "sfx typo + sfx fx + sfx booms → SFX/",
        group: "Actions",
        icon: "layers",
        run: () => {
          setFolderStrategy(folderStrategy === "similar" ? "off" : "similar");
          setView("arrange");
        },
      },
      {
        id: "folders-purpose",
        label: folderStrategy === "purpose" ? "Stop grouping folders" : "Group folders by purpose",
        desc: "foley + whooshes + ambience → Sound Effects/",
        group: "Actions",
        icon: "sparkles",
        run: () => {
          setFolderStrategy(folderStrategy === "purpose" ? "off" : "purpose");
          setView("arrange");
        },
      },
      {
        id: "folders-by-type",
        label: folderStrategy === "kind" ? "Stop organising folders" : "Organise folders by kind",
        desc: "Move folders into the kind they mostly hold — Images/, Videos/, Code/…",
        group: "Actions",
        icon: "folder",
        run: () => {
          setFolderStrategy(folderStrategy === "kind" ? "off" : "kind");
          setView("arrange");
        },
      },
      {
        id: "folders-by-year",
        label: folderStrategy === "year" ? "Stop organising folders by year" : "Organise folders by year",
        desc: "Group folders under the year their contents belong to",
        group: "Actions",
        icon: "clock",
        run: () => {
          setFolderStrategy(folderStrategy === "year" ? "off" : "year");
          setView("arrange");
        },
      },
      {
        id: "refresh-icons",
        label: "Refresh Windows icons",
        desc: "Taskbar or folder icon still showing the old artwork? This flushes the shell cache",
        group: "Windows",
        icon: "refresh",
        run: () => void handleRefreshShell(),
      },
    );

    for (const item of THEMES) {
      list.push({ id: `theme-${item.id}`, label: `Theme: ${item.label}`, group: "Appearance", icon: "palette", run: () => setTheme(item.id) });
    }

    list.push(
      {
        id: "about",
        label: "About ArrangeIt",
        desc: `v${APP_VERSION} · Developed by Qmer`,
        group: "Help",
        icon: "info",
        run: () => setAboutOpen(true),
      },
      {
        id: "audition",
        label: autoPreview ? "Turn off smart audition" : "Turn on smart audition",
        desc: "Preview as you browse · audio plays automatically",
        group: "Appearance",
        icon: autoPreview ? "pause" : "play",
        run: () => setAutoPreview(!autoPreview),
      },
      {
        id: "rename-folders",
        label: "Batch rename folders",
        group: "Actions",
        icon: "pencil",
        run: () => {
          setRenameMode("folders");
          setView("rename");
        },
      },
      {
        id: "smart",
        label: "Smart organise…",
        desc: "Reads names and types — mixed work included",
        group: "Actions",
        icon: "zap",
        run: () => {
          setRule((prev) => ({ ...prev, mode: "smart" }));
          setView("arrange");
        },
      },
      {
        id: "persona",
        label: "Arrange by profession…",
        desc: "14 structures — designer, video, coder, student…",
        group: "Actions",
        icon: "layers",
        run: () => {
          setRule((prev) => ({ ...prev, mode: "profession" }));
          setView("arrange");
        },
      },
    );

    list.push({
      id: "effects",
      label: effects === "low" ? "Turn glass effects back on" : "Performance mode (less blur)",
      group: "Appearance",
      icon: "zap",
      run: () => setEffects(effects === "low" ? "high" : "low"),
    });

    for (const folder of allFolders.slice(0, 12)) {
      list.push({
        id: `folder-${folder.path}`,
        label: `Style ${folder.name}`,
        desc: humanBytes(folder.bytes),
        group: "Folders",
        icon: "folder",
        run: () => {
          setActiveFolder(folder.path);
          setView("styles");
        },
      });
    }

    return list;
  }, [
    addStyleFolder,
    allFolders,
    autoPreview,
    chooseFolder,
    effects,
    exportPlan,
    handleArrange,
    handleAutoStyle,
    handleRefreshShell,
    handleRemoveAllStyles,
    handleUndo,
    keepOnePerFolder,
    rule,
    runDuplicateScan,
    runScan,
  ]);

  /* ---------------- keyboard ---------------- */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (typing) {
        if (event.key === "Escape") (el as HTMLInputElement).blur();
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("file-search")?.focus();
      } else if (event.key === "F5") {
        event.preventDefault();
        runScan();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
        event.preventDefault();
        void chooseFolder();
      } else if (autoPreview && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        // Smart audition: arrow through the folder without touching the mouse.
        event.preventDefault();
        stepActive(event.key === "ArrowDown" ? 1 : -1);
      } else if (event.key >= "1" && event.key <= String(TABS.length) && !event.ctrlKey && !event.metaKey) {
        setView(defaultView(TABS[Number(event.key) - 1].id));
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        void handleUndo();
      } else if (event.key === "Enter" && view === "arrange") {
        void handleArrange();
      } else if (event.key === "Escape") {
        if (paletteOpen) setPaletteOpen(false);
        else setSelection(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [autoPreview, chooseFolder, handleArrange, handleUndo, paletteOpen, runScan, stepActive, tab]);

  const counts: Partial<Record<ViewId, number>> = {
    duplicates: visibleGroups.length,
    rename: renameRows.filter((r) => r.changed).length,
    styles: styledFolderNames.size,
    insights: insights.length,
  };

  const activeFolderEntry = allFolders.find((folder) => folder.path === activeFolder);
  const canStyle = Boolean(root) || allFolders.some((folder) => folder.path.includes("\\"));
  const runningTask = tasks[tasks.length - 1];
  const elapsed = runningTask ? Math.max(0, Math.floor((clock - runningTask.startedAt) / 1000)) : 0;

  return (
    <div className="app">
      <div className="aurora" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="noise" aria-hidden="true" />

      <TopBar
        tab={tab}
        view={view}
        setTab={(next) => setView(defaultView(next))}
        counts={counts}
        root={root}
        demo={!tauri}
        onPick={() => void chooseFolder()}
        onOpen={(path) => void openFolder(path)}
        onScan={runScan}
        busy={busy}
        theme={theme}
        setTheme={setTheme}
        lastUndo={undoStack[undoStack.length - 1] ?? null}
        onUndo={() => void handleUndo()}
        onPalette={() => setPaletteOpen(true)}
        reduceEffects={effects === "low"}
        onReduceEffects={(value) => setEffects(value ? "low" : "high")}
        onAbout={() => setAboutOpen(true)}
      />

      {/* One segmented box, not a scrolling strip: the label and the box are the same
          object, and the bar only exists for tabs that genuinely hold two screens. */}
      {viewsOf(tab).length > 1 ? (
        <div className="subnav">
          <div className="subtabs" role="tablist" aria-label={`${tab} views`}>
            {viewsOf(tab).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                className="subtab"
                aria-selected={view === item.id}
                aria-label={item.label}
                title={item.hint}
                onClick={() => setView(item.id)}
              >
                <Icon name={item.icon} size={13} />
                {item.label}
                {counts[item.id] ? <span className="pill">{counts[item.id]}</span> : null}
              </button>
            ))}
          </div>
          <span className="subnav-hint">{VIEW_BY_ID.get(view)?.hint}</span>
        </div>
      ) : null}

      {scanProgress ? <ScanRail progress={scanProgress} /> : null}

      {interrupted ? (
        <div className="banner warn" role="alert">
          <Icon name="alert" size={13} />
          <span>
            <strong>{interrupted.label}</strong> started at{" "}
            {new Date(interrupted.at).toLocaleString()} and did not report back — the app was closed or stopped while
            it was working. Scan the folder again to see what actually happened; History may not match the disk until
            you do.
          </span>
          <span className="spacer" />
          <button
            className="btn sm"
            type="button"
            onClick={() => {
              if (root) void scanInto(root, true);
              setInterrupted(null);
            }}
          >
            <Icon name="refresh" size={11} />
            Scan again
          </button>
          <button className="btn sm ghost" type="button" onClick={() => setInterrupted(null)}>
            Dismiss
          </button>
        </div>
      ) : null}

      {scanTruncated ? (
        <div className="banner warn" role="alert">
          <Icon name="alert" size={13} />
          <span>
            This folder has more than {SCAN_LIMIT.toLocaleString()} files, so ArrangeIt stopped counting. Everything
            below is real — there is simply more of it. Scan a subfolder to work through the rest.
          </span>
          <span className="spacer" />
          <button className="btn sm" type="button" onClick={() => void chooseFolder()}>
            <Icon name="folder" size={11} />
            Scan a subfolder
          </button>
          <button
            className="btn sm ghost"
            type="button"
            onClick={() => setScanTruncated(false)}
            title="Hide this notice; it comes back on the next scan"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div className="workspace">
        <section className="panel" aria-label="Files">
          <FileList
            files={files}
            selected={selection}
            activeId={activeId}
            root={root}
            busy={busy}
            recursive={recursive}
            demo={!tauri}
            onToggle={toggle}
            onActivate={focusFile}
            onToggleAll={toggleAll}
            autoPreview={autoPreview}
            onToggleAutoPreview={setAutoPreview}
            onFocusFile={focusAndSelect}
            onPick={() => void chooseFolder()}
            folders={childFolderRows}
            onOpenFolder={(path) => void openFolder(path)}
            onProtect={(path) => protectFolder(path)}
            onUnprotect={(path) => unprotectFolder(path)}
            isProtected={isFolderProtected}
            canUp={canGoUp}
            onUp={() => void openFolder(parentPath)}
            onRecursiveChange={(value) => {
              setRecursive(value);
              if (root) void scanInto(root, false, value);
            }}
          />
        </section>

        {/*
          Every tab renders inside its own boundary. Before this, one thrown
          value while planning — a huge folder, an unexpected file — unmounted
          the whole tree and left the window blank. Now the failing tab explains
          itself and everything else keeps working.
        */}
        <PanelBoundary key={view} name={PANEL_NAMES[view]} onRecover={handlePanelRecover}>
        {view === "arrange" ? (
          <ArrangeTab
            rule={rule}
            excludedCount={excludedCount}
            setRule={setRule}
            items={items}
            summary={summary}
            scope={scope}
            setScope={setScope}
            onApply={() => void handleArrange()}
            onExport={() => void exportPlan()}
            busy={busy}
            presets={PRESETS}
            onPreset={(preset) => setRule({ ...rule, ...preset.patch })}
            files={scopedFiles}
            plan={plan}
            recursive={recursive}
            folderMoves={folderMoves}
            folderGroups={folderPlan.groups}
            folderStrategy={folderStrategy}
            housePlan={shapedHouse}
            houseShape={houseShape}
            onHouseShape={chooseHouseShape}
            root={root}
            empties={emptyReport.junk}
            busyEmpty={busy}
            onRemoveEmpties={(rels) => void removeEmptyFolders(rels)}
            onReviewEmpties={() => setEmptyReviewOpen(true)}
            houseVisible={houseDepth <= 1}
            onFoldHouse={() => void handleFoldHouse()}
            onFolderStrategy={setFolderStrategy}
            onOrganiseFolders={() => void handleOrganiseFolders()}
            lastRun={lastRun}
            onUndo={() => void handleUndo()}
            relatedGroups={scattered}
            onShowRelated={(cluster) => {
              const ids = cluster.files.map((file) => file.id);
              setSelection(new Set(ids));
              setActiveId(ids[0] ?? null);
              showToast(`“${cluster.label}” — ${ids.length} files selected`);
            }}
          />
        ) : null}

        {view === "rules" ? (
          <RulesTab
            rules={rules}
            onChange={setRules}
            preview={rulePreview}
            previewAt={rulePreviewAt}
            checking={rulesChecking}
            onCheck={() => void checkRules()}
            onRun={(matches, label) => void runRules(matches, label)}
            busy={busy}
            autoOn={autoMode.on}
            onAutoOn={(on) => setAutoMode({ ...autoMode, on })}
            autoEvery={autoMode.every}
            onAutoEvery={(every) => setAutoMode({ ...autoMode, every })}
            defaultFolder={root}
            onPickFolder={pickFolder}
            suggestions={ruleSuggestions}
            onAdopt={adoptSuggestion}
          />
        ) : null}

        {view === "compare" ? (
          <CompareTab
            root={root}
            folders={folders}
            recent={recentFolders}
            left={compareLeft}
            right={compareRight}
            hashed={compareHashed}
            busy={compareBusy}
            report={compareReport}
            analysable={Boolean(compareLeft && compareRight && !sameRoot(compareLeft, compareRight))}
            plan={comparePreview}
            onLeft={(path) => {
              setCompareLeft(normalizeRoot(path));
              setCompareReport(null);
            }}
            onRight={(path) => {
              setCompareRight(normalizeRoot(path));
              setCompareReport(null);
            }}
            onSwap={() => {
              setCompareLeft(normalizeRoot(compareRight));
              setCompareRight(normalizeRoot(compareLeft));
              setCompareReport(null);
            }}
            onBrowse={(side) => void browseCompareSide(side)}
            onHashed={setCompareHashed}
            onCompare={() => void handleCompare()}
            onKeep={handleCompareKeep}
            onConfirm={() => void applyComparePlan()}
            onCancelPlan={() => setComparePreview(null)}
          />
        ) : null}

        {view === "duplicates" ? (
          <DuplicatesTab
            groups={visibleGroups}
            options={dupOptions}
            setOptions={setDupOptions}
            filter={dupFilter}
            setFilter={setDupFilter}
            strategy={keeperStrategy}
            setStrategy={(next) => {
              setKeeperStrategy(next);
              setKeepers({});
            }}
            keepers={keepers}
            setKeeper={(groupId, fileId) => setKeepers((prev) => ({ ...prev, [groupId]: fileId }))}
            ignoredCount={ignoredGroups.size}
            onIgnore={(groupId) =>
              setIgnoredGroups((prev) => {
                const next = new Set(prev);
                if (next.has(groupId)) next.delete(groupId);
                else next.add(groupId);
                return next;
              })
            }
            onClearIgnored={() => setIgnoredGroups(new Set())}
            pending={pending}
            onTogglePending={togglePending}
            onSelectAllButKeepers={selectAllExtras}
            onKeepOnePerFolder={keepOnePerFolder}
            onDelete={() => void handleDeleteDuplicates()}
            onScan={() => void runDuplicateScan()}
            onExport={() => void exportDuplicateReport()}
            busy={busy}
            scanned={scanned}
            scannedAt={scannedAt}
            hashing={hashing}
            hashProgress={hashProgress}
            activeId={activeId}
            onPreview={(file) => focusFile(file.id)}
          />
        ) : null}

        {view === "rename" ? (
          <RenameTab
            mode={renameMode}
            setMode={setRenameMode}
            options={renameOptions}
            setOptions={setRenameOptions}
            rows={renameRows}
            folderRows={folderRows}
            onApply={() => void (renameMode === "folders" ? handleRenameFolders() : handleRename())}
            onExport={() => void exportRename()}
            busy={busy}
          />
        ) : null}

        {view === "styles" ? (
          <FoldersTab
            folders={allFolders}
            styles={styles}
            active={activeFolder}
            setActive={(folder) => {
              setActiveFolder(folder);
              setSteps(null);
            }}
            update={updateStyle}
            onApply={() => void handleApplyStyle()}
            onReset={() => void handleResetStyle()}
            onRefresh={() => void handleRefreshShell()}
            onPreset={(preset) => applyPresetToStyle(preset)}
            onAddFolder={() => void addStyleFolder()}
            onAutoStyle={() => void handleAutoStyle()}
            autoBusy={autoBusy}
            steps={steps}
            busy={busy}
            root={root}
            canStyle={canStyle}
            activeName={activeFolderEntry?.name}
            styled={Boolean(activeFolder) && appliedStyles.has(activeFolder)}
            files={files}
            applied={appliedStyles}
            onRemoveAll={() => void handleRemoveAllStyles()}
            removing={bulkRemoving}
            onHideToggle={(hide) => {
              if (!activeFolder) return;
              updateStyle(activeFolder, { hideSystemFiles: hide });
              if (!appliedStyles.has(activeFolder)) return;
              const task = beginTask(hide ? "Hiding desktop.ini" : "Showing desktop.ini");
              void toggleDesktopIni(activeFolder, hide)
                .then((step) => {
                  const undoId = pushUndo({
                    id: uid("undo"),
                    kind: "style",
                    label: `${hide ? "Hid" : "Showed"} desktop.ini in ${baseName(activeFolder)}`,
                    entries: [step.command],
                  });
                  if (undoId) {
                    reverters.current.set(undoId, async () => {
                      const back = await toggleDesktopIni(activeFolder, !hide);
                      return { ok: back.ok, detail: back.detail ?? "Toggled back" };
                    });
                  }
                  pushLog("style", step.command, step.detail, undoId);
                  showToast(step.detail, step.ok ? "ok" : "error");
                })
                .catch((error) => {
                  pushLog("error", "desktop.ini toggle failed", String(error));
                  showToast(String(error), "error");
                })
                .finally(() => endTask(task));
            }}
          />
        ) : null}

        {view === "insights" ? (
          <InsightsTab
            insights={insights}
            stats={{
              files: files.length,
              bytes: humanBytes(totalBytes),
              folders: allFolders.length,
              reclaimable: humanBytes(duplicateGroups.reduce((sum, g) => sum + g.reclaimable, 0)),
            }}
            onRun={(insight) => void handleInsight(insight)}
            onShow={showInsightFiles}
            onAction={handleInsightAction}
            onDismiss={dismissInsight}
            busy={busy || hashing}
            planBusy={planBusy}
            analysing={analysing}
          />
        ) : null}

        {view === "history" ? (
          <LogTab
            entries={log}
            actions={actions}
            onUndo={(record) => void handleUndo(record)}
            onClear={() => {
              setLog([]);
              setActions((prev) => prev.filter((action) => !action.undone));
            }}
            onUndoLast={() => void handleUndo()}
          />
        ) : null}

        {view === "settings" ? (
          <SettingsTab
            settings={settings}
            onChange={applySettings}
            root={root}
            recentFolders={recentFolders}
            excludedFolders={excludedFolders}
            onOpenRecent={(path) => void openFolder(path)}
            onForgetRecent={(path) => setRecentFolders(forgetRecentFolder(path))}
            onExclude={(path) => setExcludedFolders(writeExcludedFolders([...excludedFolders, path]))}
            onUnexclude={(path) =>
              setExcludedFolders(writeExcludedFolders(excludedFolders.filter((entry) => entry !== path)))
            }
            emptyJunk={emptyReport.junk.length}
            onOpenEmptyReview={() => setEmptyReviewOpen(true)}
            onLearnFromFolder={learnFromThisFolder}
            onUseTemplate={previewTemplate}
            onRemoveTemplate={removeTemplate}
            onExport={() => void exportLearned()}
            onImport={importLearned}
            onReset={resetLearning}
            notice={settingsNotice}
          />
        ) : null}

        </PanelBoundary>

        <PreviewPane
          file={activeFile}
          targetFolder={activeTarget}
          onReveal={(path) => void revealInExplorer(path)}
          autoPlay={autoPreview}
          audition
        />
      </div>

      <footer className="statusbar">
        <span className="status-mode" data-live={tauri && Boolean(root)}>
          {!tauri ? "Browser demo" : root ? "Live folder" : "No folder"}
        </span>
        <span>
          {files.length} file{files.length === 1 ? "" : "s"} · {humanBytes(totalBytes)}
        </span>
        {selection.size > 0 ? <span>{selection.size} selected</span> : null}
        <span className="sep" />
        <span className="mono">{rule.mode}</span>
        <span className="sep" />
        <span>
          {insights.length} suggestions
          {analysing ? (
            <>
              {" · "}
              <span className="analyse-chip" role="status" aria-live="polite">
                analysing…
              </span>
            </>
          ) : null}
        </span>
        <span className="spacer" />

        {tasks.map((task) => (
          <span className="taskchip" key={task.id}>
            <Spinner />
            <span className="ellipsis" style={{ maxWidth: 220 }}>
              {task.label}
              {task.id === runningTask?.id && elapsed > 2 ? ` · ${elapsed}s` : ""}
            </span>
            {task.cancellable ? (
              <button className="btn sm ghost" onClick={() => cancelTask(task.id)} title="Stop waiting for this task">
                Cancel
              </button>
            ) : null}
          </span>
        ))}

        {effects === "low" ? (
          <button className="btn sm ghost" onClick={() => setEffects("high")} title="Glass effects are off for speed">
            <Icon name="zap" size={11} /> Fast mode
          </button>
        ) : null}
        <button className="btn sm ghost" onClick={() => setAboutOpen(true)} title="About ArrangeIt">
          <Icon name="info" size={11} /> v{APP_VERSION}
        </button>
      </footer>

      {toast ? (
        <div className="toast" data-kind={toast.kind} role="status" aria-live="polite" aria-atomic="true">
          <span className="dot" aria-hidden="true" />
          <span>{toast.message}</span>
          <button className="btn sm ghost" onClick={() => setToast(null)} aria-label="Dismiss">
            <Icon name="close" size={12} />
          </button>
        </div>
      ) : null}

      <EmptyReview
        open={emptyReviewOpen}
        root={root}
        folders={emptyReport.junk}
        busy={busy}
        onClose={() => setEmptyReviewOpen(false)}
        onKeep={keepEmptyFolders}
        onRemove={(rels) => void removeEmptyFolders(rels)}
      />

      <TemplatePreview
        plan={templatePlan}
        busy={busy}
        onApply={() => void applyTemplatePlan()}
        onClose={() => setTemplatePlan(null)}
      />

      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
    </div>
  );
}

/**
 * The scan rail: a thin line that only claims a percentage once the scanner has
 * counted what it is working through, plus the running total while it counts.
 */
function ScanRail({ progress }: { progress: ScanProgress }) {
  const percent = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null;
  const stage =
    progress.stage === "indexing" ? "Indexing" : progress.stage === "reading" ? "Reading" : "Hashing";
  return (
    <div className={`scan-rail${percent === null ? " counting" : ""}`} role="status" aria-live="polite">
      <span className="scan-rail-stage">
        {stage}
        {progress.current ? <span className="scan-rail-where"> · {progress.current}</span> : null}
      </span>
      <span className="scan-rail-track">
        <span className="scan-rail-fill" style={{ width: percent === null ? "34%" : `${percent}%` }} />
      </span>
      <span className="scan-rail-value">
        {percent === null ? `${progress.done.toLocaleString()} found` : `${percent}% · ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()}`}
      </span>
    </div>
  );
}
