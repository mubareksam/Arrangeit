import { useEffect, useRef, useState } from "react";
import type { UndoRecord } from "../lib/organizer/types";
import { BrandMark } from "./BrandMark";
import { Icon, type IconName } from "./Icon";
import { Kbd, Spinner } from "./ui";

/**
 * Seven tabs, nine views.
 *
 * Tabs only hold screens that do the same kind of job: *Organise* arranges files
 * (the plan and the rules that file them automatically), *Clean* finds things
 * (duplicates, and two folders side by side). Styles, Insights, History, Rename and
 * Settings are their own jobs and are not hidden behind a second row — 2.10.1 moved
 * them back out after the first try at this put unrelated screens together.
 */
export type TabId = "organise" | "clean" | "rename" | "styles" | "insights" | "history" | "settings";

export type ViewId =
  | "arrange"
  | "rules"
  | "duplicates"
  | "compare"
  | "rename"
  | "styles"
  | "insights"
  | "history"
  | "settings";

export interface ViewDef {
  id: ViewId;
  tab: TabId;
  label: string;
  hint: string;
  icon: IconName;
}

export const TABS: { id: TabId; label: string; icon: IconName }[] = [
  { id: "organise", label: "Organise", icon: "layers" },
  { id: "clean", label: "Clean", icon: "scan" },
  { id: "rename", label: "Rename", icon: "pencil" },
  { id: "styles", label: "Styles", icon: "folder" },
  { id: "insights", label: "Insights", icon: "sparkles" },
  { id: "history", label: "History", icon: "history" },
  { id: "settings", label: "Settings", icon: "sliders" },
];

export const VIEWS: ViewDef[] = [
  { id: "arrange", tab: "organise", label: "Arrange", hint: "What to move, and where", icon: "sort" },
  { id: "rules", tab: "organise", label: "Rules", hint: "File new files as they arrive", icon: "zap" },
  { id: "duplicates", tab: "clean", label: "Duplicates", hint: "The same file twice", icon: "duplicate" },
  { id: "compare", tab: "clean", label: "Compare", hint: "Two folders, side by side", icon: "compare" },
  { id: "rename", tab: "rename", label: "Rename", hint: "Files and folders, one pattern", icon: "pencil" },
  { id: "styles", tab: "styles", label: "Styles", hint: "How folders look", icon: "folder" },
  { id: "insights", tab: "insights", label: "Insights", hint: "What ArrangeIt has noticed", icon: "sparkles" },
  { id: "history", tab: "history", label: "History", hint: "What happened — and undo", icon: "history" },
  { id: "settings", tab: "settings", label: "Settings", hint: "Preferences, backup, about", icon: "sliders" },
];

export const VIEW_BY_ID = new Map(VIEWS.map((view) => [view.id, view]));

export const viewsOf = (tab: TabId): ViewDef[] => VIEWS.filter((view) => view.tab === tab);

export const tabOf = (view: ViewId): TabId => VIEW_BY_ID.get(view)?.tab ?? "organise";

export const defaultView = (tab: TabId): ViewId => viewsOf(tab)[0]?.id ?? "arrange";

export const THEMES: { id: string; label: string; chip: string }[] = [
  { id: "dusk", label: "Dusk", chip: "linear-gradient(140deg,#5b9dff,#8b7bff)" },
  { id: "midnight", label: "Midnight", chip: "linear-gradient(140deg,#2dd4bf,#4ade80)" },
  { id: "amber", label: "Amber", chip: "linear-gradient(140deg,#f0a03c,#ec7b45)" },
  { id: "paper", label: "Paper", chip: "linear-gradient(140deg,#ffffff,#dbe4f0)" },
];

function Crumbs({
  root,
  demo,
  onOpen,
  onPick,
}: {
  root: string;
  demo: boolean;
  onOpen: (path: string) => void;
  onPick: () => void;
}) {
  const parts = root ? root.split(/[\\/]+/).filter(Boolean) : [];
  const separator = root.includes("\\") ? "\\" : "/";
  const shown = parts.slice(-3);
  const offset = parts.length - shown.length;
  const pathAt = (index: number) => `${parts.slice(0, index + 1).join(separator)}${separator}`;
  return (
    <div className="crumbs">
      {parts.length === 0 ? (
        <button className="crumb last" onClick={onPick}>
          {demo ? "Demo folder — pick a real one" : "Choose a folder…"}
        </button>
      ) : (
        <>
          {offset > 0 ? (
            <button
              className="crumb"
              onClick={() => onOpen(pathAt(0))}
              title={`Go to ${pathAt(0)}`}
              aria-label="Go to the top folder"
            >
              …
            </button>
          ) : null}
          {shown.map((part, index) => {
            const absolute = index + offset;
            const last = index === shown.length - 1;
            return (
              <span key={`${part}-${index}`} className="row" style={{ gap: 2, minWidth: 0 }}>
                {index > 0 || offset > 0 ? <span className="crumb-sep">›</span> : null}
                <button
                  className={`crumb ${last ? "last" : ""}`}
                  onClick={() => onOpen(pathAt(absolute))}
                  title={last ? root : `Go to ${pathAt(absolute)}`}
                >
                  {part}
                </button>
              </span>
            );
          })}
        </>
      )}
    </div>
  );
}

export function TopBar({
  tab,
  setTab,
  counts,
  root,
  demo,
  onPick,
  onOpen,
  onScan,
  busy,
  theme,
  setTheme,
  lastUndo,
  onUndo,
  onPalette,
  reduceEffects,
  onReduceEffects,
  onAbout,
}: {
  tab: TabId;
  view: ViewId;
  setTab: (tab: TabId) => void;
  counts: Partial<Record<ViewId, number>>;
  root: string;
  demo: boolean;
  onPick: () => void;
  onOpen: (path: string) => void;
  onScan: () => void;
  busy: boolean;
  theme: string;
  setTheme: (theme: string) => void;
  lastUndo: UndoRecord | null;
  onUndo: () => void;
  onPalette: () => void;
  reduceEffects: boolean;
  onReduceEffects: (value: boolean) => void;
  onAbout: () => void;
}) {
  const [themeOpen, setThemeOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!themeOpen) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setThemeOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [themeOpen]);

  return (
    <header className="topbar">
      <button className="brand" onClick={onAbout} title="About ArrangeIt">
        <BrandMark size={29} />
        <span className="brand-name">ArrangeIt</span>
      </button>

      <Crumbs root={root} demo={demo} onPick={onPick} onOpen={onOpen} />

      <button className="iconbtn bordered" onClick={onPick} title="Choose a folder (Ctrl+O)" aria-label="Choose a folder">
        <Icon name="folder" size={14} />
      </button>

      <button className="iconbtn bordered" onClick={onScan} disabled={busy} title="Rescan (F5)">
        {busy ? <Spinner /> : <Icon name="refresh" size={14} />}
      </button>

      <button className="iconbtn bordered wide" onClick={onPalette} title="Command palette (Ctrl+K)">
        <Icon name="command" size={13} />
        <Kbd>K</Kbd>
      </button>

      <span className="spacer" />

      <nav className="tabs" role="tablist" aria-label="Workspace">
        {TABS.map((item, index) => {
          // A tab shows the total of what its views are holding, so moving the
          // counts behind the views does not hide them.
          const count = viewsOf(item.id).reduce((sum, view) => sum + (counts[view.id] ?? 0), 0);
          return (
            <button
              key={item.id}
              role="tab"
              className="tab"
              aria-selected={tab === item.id}
              aria-label={item.label}
              onClick={() => setTab(item.id)}
              title={`${item.label} (${index + 1})`}
            >
              <Icon name={item.icon} size={14} />
              <span className="tab-label">{item.label}</span>
              {count ? <span className="pill">{count}</span> : null}
            </button>
          );
        })}
      </nav>

      <span className="spacer" />

      <button className="iconbtn" onClick={onUndo} disabled={!lastUndo} title={lastUndo?.label ?? "Nothing to undo"}>
        <Icon name="undo" size={15} />
      </button>

      <div style={{ position: "relative" }} ref={menuRef}>
        <button
          className="iconbtn bordered"
          onClick={() => setThemeOpen((open) => !open)}
          aria-expanded={themeOpen}
          title="Appearance"
        >
          <Icon name="palette" size={14} />
        </button>
        {themeOpen ? (
          <div
            className="glass fade"
            style={{
              position: "absolute",
              right: 0,
              top: 38,
              zIndex: 30,
              display: "flex",
              flexDirection: "column",
              gap: 3,
              padding: 6,
              minWidth: 148,
              borderRadius: 14,
              boxShadow: "var(--shadow-lg), inset 0 1px 0 var(--glass-hi)",
            }}
          >
            {THEMES.map((item) => (
              <button
                key={item.id}
                className="themebtn"
                data-active={theme === item.id}
                onClick={() => {
                  setTheme(item.id);
                  setThemeOpen(false);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "6px 8px",
                  borderRadius: 8,
                  border: "1px solid transparent",
                  background: theme === item.id ? "var(--accent-soft)" : "transparent",
                  color: theme === item.id ? "var(--text)" : "var(--text-2)",
                  fontSize: 12,
                  textAlign: "left",
                }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 4,
                    background: item.chip,
                    boxShadow: "inset 0 0 0 1px rgb(0 0 0 / .25)",
                  }}
                />
                {item.label}
                {theme === item.id ? <Icon name="check" size={12} style={{ marginLeft: "auto" }} /> : null}
              </button>
            ))}
            <div style={{ height: 1, background: "var(--border-soft)", margin: "4px 2px" }} />
            <button
              className="themebtn"
              onClick={() => onReduceEffects(!reduceEffects)}
              title="Turns off the aurora animation and backdrop blur for slower machines"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 8px",
                borderRadius: 8,
                border: "1px solid transparent",
                background: "transparent",
                color: "var(--text-2)",
                fontSize: 12,
                textAlign: "left",
              }}
            >
              <Icon name="zap" size={12} />
              Fast mode
              {reduceEffects ? <Icon name="check" size={12} style={{ marginLeft: "auto", color: "var(--accent)" }} /> : null}
            </button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
