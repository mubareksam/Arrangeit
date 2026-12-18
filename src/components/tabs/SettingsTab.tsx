/**
 * The one place where everything ArrangeIt learned can be seen, changed and
 * thrown away.
 *
 * Six sections, each one the property of the feature it configures:
 *
 *   Protection   — the folders ArrangeIt must never touch, and why
 *   Learning     — habits and learned structures, and how sure is sure enough
 *   Insights     — which suggestion types appear, and their thresholds
 *   Empty folders— scaffold names and folders to leave alone
 *   House        — folders to create even when they would be empty
 *   Your data    — export, import, forget
 *
 * Every control writes through `onChange` to the single `arrangeit.settings`
 * record; nothing here persists anything on its own.
 */

import { useRef, useState } from "react";
import { Icon } from "../Icon";
import type { Settings } from "../../lib/organizer/settings";
import { DEFAULT_SCAFFOLD_NAMES } from "../../lib/organizer/settings";
import type { StructureTemplate } from "../../lib/organizer/templates";
import { describeTemplate } from "../../lib/organizer/templates";
import type { InsightKind } from "../../lib/organizer/types";

const KIND_LABEL: Record<InsightKind, string> = {
  duplicates: "Duplicate files",
  screenshots: "Loose screenshots",
  large: "Large files",
  stale: "Stale files",
  mixed: "Junk drawers",
  similar: "Look-alike names",
  unstyled: "Folders without icons",
  installers: "Old installers",
  "empty-folders": "Empty folders",
  scattered: "Related files apart",
  naming: "Naming inconsistencies",
  "protection-review": "Protected folders to re-check",
  "template-opportunity": "A structure you keep using",
};

const SECTIONS = [
  { id: "protection", label: "Protection", icon: "shield" },
  { id: "learning", label: "Learning", icon: "sparkles" },
  { id: "insights", label: "Insights", icon: "zap" },
  { id: "empty", label: "Empty folders", icon: "folder" },
  { id: "house", label: "The house", icon: "layers" },
  { id: "folders", label: "Folders", icon: "grid" },
  { id: "data", label: "Your data", icon: "archive" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const percent = (value: number) => `${Math.round(value * 100)} %`;

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="settings-toggle">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        {label}
        {hint ? <em>{hint}</em> : null}
      </span>
    </label>
  );
}

export function SettingsTab({
  settings,
  onChange,
  root,
  emptyJunk,
  onOpenEmptyReview,
  onLearnFromFolder,
  onUseTemplate,
  onRemoveTemplate,
  onExport,
  onImport,
  onReset,
  notice,
  recentFolders = [],
  excludedFolders = [],
  onOpenRecent,
  onForgetRecent,
  onExclude,
  onUnexclude,
}: {
  settings: Settings;
  onChange: (next: Settings) => void;
  root: string;
  /** Empty folders that would be suggested right now. */
  emptyJunk: number;
  onOpenEmptyReview: () => void;
  onLearnFromFolder: () => void;
  /** Opens the preview — the template is never applied from this button. */
  onUseTemplate: (template: StructureTemplate) => void;
  onRemoveTemplate: (id: string) => void;
  onExport: () => void;
  onImport: (json: string) => void;
  onReset: (dropProtections: boolean) => void;
  notice?: string | null;
  /** v2.6 — folders opened recently, newest first. */
  recentFolders?: string[];
  /** v2.6 — folders the planner must never touch. */
  excludedFolders?: string[];
  onOpenRecent?: (path: string) => void;
  onForgetRecent?: (path: string) => void;
  onExclude?: (path: string) => void;
  onUnexclude?: (path: string) => void;
}) {
  const [section, setSection] = useState<SectionId>("protection");
  const [path, setPath] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [reason, setReason] = useState("");
  const [shallow, setShallow] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const patch = (next: Partial<Settings>) => onChange({ ...settings, ...next });

  const patchProtection = (next: Partial<Settings["protection"]>) =>
    patch({ protection: { ...settings.protection, ...next } });
  const patchLearning = (next: Partial<Settings["learning"]>) => patch({ learning: { ...settings.learning, ...next } });
  const patchInsights = (next: Partial<Settings["insights"]>) => patch({ insights: { ...settings.insights, ...next } });
  const patchEmpty = (next: Partial<Settings["empty"]>) => patch({ empty: { ...settings.empty, ...next } });
  const patchHouse = (next: Partial<Settings["house"]>) => patch({ house: { ...settings.house, ...next } });

  const entries = settings.protection.entries;
  const userEntries = entries.filter((entry) => entry.source === "user");

  const addEntry = () => {
    const target = path.trim() || root;
    if (!target) return;
    const entry = {
      id: `prot-${Date.now().toString(36)}`,
      path: target,
      reason: reason.trim() || undefined,
      createdAt: new Date().toISOString(),
      source: "user" as const,
      shallow: shallow || undefined,
    };
    // Replacing the same path keeps the list tidy and the reason fresh.
    const others = entries.filter((existing) => existing.path.toLowerCase() !== target.toLowerCase());
    patchProtection({ entries: [...others, entry] });
    setPath("");
    setReason("");
    setShallow(false);
  };

  const learnable = settings.templates.filter((template) => template.source === "learned");

  return (
    <div className="panel settings">
      <div className="panel-head">
        <span className="panel-title">
          <Icon name="sliders" size={14} />
          Settings
        </span>
        <span className="panel-sub">· everything ArrangeIt remembers, in one file</span>
        <span className="spacer" />
        <span className="hint mono">arrangeit.settings</span>
      </div>

      <div className="settings-body">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              className={`settings-nav-item${section === item.id ? " active" : ""}`}
              onClick={() => setSection(item.id)}
              type="button"
            >
              <Icon name={item.icon} size={13} />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="settings-pane">
          {notice ? (
            <div className="settings-notice">
              <Icon name="info" size={12} /> {notice}
            </div>
          ) : null}

          {section === "protection" ? (
            <>
              <h3 className="settings-h">Protected folders</h3>
              <p className="hint">
                ArrangeIt leaves these alone completely — files are not moved out, the folder is not moved or merged, and
                the file plan says why. {root ? <span className="mono">{root}</span> : null}
              </p>

              <div className="settings-add">
                <input
                  className="input"
                  placeholder={root || "C:\\Users\\you\\Downloads\\Clients\\Acme"}
                  value={path}
                  onChange={(event) => setPath(event.target.value)}
                  aria-label="Folder to protect"
                />
                <input
                  className="input"
                  placeholder="Why? (optional — shown in the plan)"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  aria-label="Why this folder is protected"
                />
                <button className="btn sm" onClick={addEntry} type="button" disabled={!path.trim() && !root}>
                  <Icon name="plus" size={11} />
                  Protect
                </button>
              </div>
              <Toggle
                checked={shallow}
                onChange={setShallow}
                label="Only this folder"
                hint="Off = everything inside it is protected too"
              />
              <Toggle
                checked={settings.protection.inheritByDefault}
                onChange={(value) => patchProtection({ inheritByDefault: value })}
                label="Protection inherits into subfolders"
                hint="Applies to entries that do not choose for themselves"
              />

              <div className="settings-list">
                {userEntries.length === 0 ? (
                  <div className="settings-empty">
                    Nothing protected yet. Hover a folder row in <strong>Files</strong> and press the shield, or paste a
                    path above.
                  </div>
                ) : (
                  userEntries.map((entry) => (
                    <div className="settings-row" key={entry.id}>
                      <span className="settings-row-icon">
                        <Icon name="shield" size={13} />
                      </span>
                      <div className="settings-row-body">
                        <div className="settings-row-title mono ellipsis" title={entry.path}>
                          {entry.path}
                        </div>
                        <div className="hint">
                          {entry.reason ? entry.reason : "no reason given"}
                          {entry.shallow ? " · this folder only" : " · includes subfolders"}
                        </div>
                      </div>
                      <button
                        className="btn sm ghost"
                        onClick={() => patchProtection({ entries: entries.filter((item) => item.id !== entry.id) })}
                        title="Remove protection"
                        type="button"
                      >
                        <Icon name="close" size={11} />
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}

          {section === "learning" ? (
            <>
              <h3 className="settings-h">What ArrangeIt has learned</h3>
              <p className="hint">
                Frequency, not magic: it counts the folders you keep choosing and offers that shape back. Nothing is ever
                applied without you pressing a button.
              </p>
              <Toggle
                checked={settings.learning.habits}
                onChange={(value) => patchLearning({ habits: value })}
                label="Remember where I file things"
                hint={`${settings.learning.habits ? "On" : "Off"} · stored locally in arrangeit.habits`}
              />
              <Toggle
                checked={settings.learning.templates}
                onChange={(value) => patchLearning({ templates: value })}
                label="Learn structures from my folders and moves"
              />
              <label className="settings-field">
                <span>Offer a learned template at</span>
                <input
                  type="range"
                  min={40}
                  max={95}
                  step={5}
                  value={Math.round(settings.learning.templateThreshold * 100)}
                  onChange={(event) => patchLearning({ templateThreshold: Number(event.target.value) / 100 })}
                />
                <strong className="tnum">{percent(settings.learning.templateThreshold)}</strong>
              </label>
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={onLearnFromFolder} type="button" disabled={!root}>
                  <Icon name="scan" size={11} />
                  Learn from this folder
                </button>
                <span className="hint">Reads the folder structure that is already here.</span>
              </div>

              <div className="settings-list">
                {learnable.length === 0 ? (
                  <div className="settings-empty">
                    No structures learned yet. Run an arrange, or press <em>Learn from this folder</em>.
                  </div>
                ) : (
                  learnable.map((template: StructureTemplate) => (
                    <div className="settings-row" key={template.id}>
                      <span className="settings-row-icon">
                        <Icon name="layers" size={13} />
                      </span>
                      <div className="settings-row-body">
                        {editing === template.id ? (
                          <input
                            className="input sm"
                            autoFocus
                            value={draftName}
                            onChange={(event) => setDraftName(event.target.value)}
                            onBlur={() => {
                              const name = draftName.trim();
                              if (name && name !== template.name) {
                                onChange({
                                  ...settings,
                                  templates: settings.templates.map((item) =>
                                    item.id === template.id ? { ...item, name } : item,
                                  ),
                                });
                              }
                              setEditing(null);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                              if (event.key === "Escape") setEditing(null);
                            }}
                            aria-label="Template name"
                          />
                        ) : (
                          <div className="settings-row-title">{template.name}</div>
                        )}
                        <div className="hint">
                          {describeTemplate(template)} · {percent(template.confidence)} of {template.sampleCount} folders
                          {template.confidence < settings.learning.templateThreshold ? " · below your threshold" : ""}
                        </div>
                      </div>
                      <button
                        className="btn sm ghost"
                        onClick={() => {
                          setDraftName(template.name);
                          setEditing(template.id);
                        }}
                        type="button"
                        title="Rename this template"
                      >
                        <Icon name="pencil" size={11} />
                      </button>
                      <button className="btn sm" onClick={() => onUseTemplate(template)} type="button">
                        <Icon name="eye" size={11} />
                        Preview
                      </button>
                      <button className="btn sm ghost" onClick={() => onRemoveTemplate(template.id)} type="button">
                        <Icon name="trash" size={11} />
                        Forget
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}

          {section === "insights" ? (
            <>
              <h3 className="settings-h">Which suggestions appear</h3>
              <p className="hint">Turning one off hides the card. Nothing is ever done automatically.</p>
              <div className="settings-grid">
                {(Object.keys(KIND_LABEL) as InsightKind[]).map((kind) => {
                  const disabled = settings.insights.disabled.includes(kind);
                  return (
                    <Toggle
                      key={kind}
                      checked={!disabled}
                      onChange={(value) =>
                        patchInsights({
                          disabled: value
                            ? settings.insights.disabled.filter((item) => item !== kind)
                            : [...settings.insights.disabled, kind],
                        })
                      }
                      label={KIND_LABEL[kind]}
                    />
                  );
                })}
              </div>

              <div className="settings-grid two">
                <label className="settings-field">
                  <span>Stale after</span>
                  <input
                    className="input sm"
                    type="number"
                    min={7}
                    max={3650}
                    value={settings.insights.staleDays}
                    onChange={(event) => patchInsights({ staleDays: Number(event.target.value) || 90 })}
                  />
                  <span className="hint">days</span>
                </label>
                <label className="settings-field">
                  <span>Large file at</span>
                  <input
                    className="input sm"
                    type="number"
                    min={10}
                    max={20000}
                    value={Math.round(settings.insights.largeBytes / (1024 * 1024))}
                    onChange={(event) => patchInsights({ largeBytes: Math.max(10, Number(event.target.value) || 500) * 1024 * 1024 })}
                  />
                  <span className="hint">MB</span>
                </label>
              </div>

              <div className="settings-field">
                <span>Hidden for now</span>
                <strong className="tnum">{Object.keys(settings.insights.dismissed).length}</strong>
                <button
                  className="btn sm ghost"
                  onClick={() => patchInsights({ dismissed: {} })}
                  type="button"
                  disabled={Object.keys(settings.insights.dismissed).length === 0}
                >
                  Bring them back
                </button>
              </div>
            </>
          ) : null}

          {section === "empty" ? (
            <>
              <h3 className="settings-h">Empty folders</h3>
              <p className="hint">
                {emptyJunk > 0
                  ? `${emptyJunk} empty folder${emptyJunk === 1 ? "" : "s"} would be reviewed right now. Nothing is removed without you confirming a plan, and removal goes to the Recycle Bin.`
                  : "No empty folders need a decision right now."}
              </p>
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={onOpenEmptyReview} type="button" disabled={emptyJunk === 0}>
                  <Icon name="folder" size={11} />
                  {emptyJunk > 0 ? `Review ${emptyJunk} folder${emptyJunk === 1 ? "" : "s"}` : "Nothing to review"}
                </button>
                <button
                  className="btn sm ghost"
                  onClick={() => patchEmpty({ keep: [] })}
                  type="button"
                  disabled={settings.empty.keep.length === 0}
                >
                  Clear “keep” list ({settings.empty.keep.length})
                </button>
              </div>

              <label className="settings-field column">
                <span>Names that always mean structure</span>
                <textarea
                  className="input"
                  rows={4}
                  value={settings.empty.ignorePatterns.join(", ")}
                  onChange={(event) =>
                    patchEmpty({
                      ignorePatterns: event.target.value
                        .split(/[,\n]/)
                        .map((item) => item.trim())
                        .filter(Boolean),
                    })
                  }
                />
                <span className="hint">
                  `src`, `assets`, `docs`, `tests` and friends are never called junk. Defaults:{" "}
                  {DEFAULT_SCAFFOLD_NAMES.slice(0, 5).join(", ")}…
                </span>
              </label>

              {settings.empty.keep.length > 0 ? (
                <div className="settings-list">
                  {settings.empty.keep.map((rel) => (
                    <div className="settings-row" key={rel}>
                      <span className="settings-row-icon">
                        <Icon name="folder" size={13} />
                      </span>
                      <div className="settings-row-body">
                        <div className="settings-row-title mono ellipsis">{rel}</div>
                        <div className="hint">kept — never suggested again</div>
                      </div>
                      <button
                        className="btn sm ghost"
                        onClick={() => patchEmpty({ keep: settings.empty.keep.filter((item) => item !== rel) })}
                        type="button"
                      >
                        Undo keep
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}

          {section === "house" ? (
            <>
              <h3 className="settings-h">Earned folders</h3>
              <p className="hint">
                A folder is only created when a file lands in it or below it. The plan shows <em>Will create</em> and{" "}
                <em>Skipped (empty)</em> before anything happens. If a template folder is empty on purpose, add it here and
                it will be created anyway.
              </p>
              <div className="settings-add">
                <input
                  className="input"
                  placeholder="Organised/Projects/Templates"
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    const value = (event.target as HTMLInputElement).value.trim().replace(/\\/g, "/");
                    if (!value) return;
                    if (!settings.house.forceFolders.includes(value)) patchHouse({ forceFolders: [...settings.house.forceFolders, value] });
                    (event.target as HTMLInputElement).value = "";
                  }}
                  aria-label="Folder to always create"
                />
                <span className="hint">Press Enter to add</span>
              </div>
              <div className="settings-list">
                {settings.house.forceFolders.length === 0 ? (
                  <div className="settings-empty">Nothing forced. The house only creates folders that hold something.</div>
                ) : (
                  settings.house.forceFolders.map((folder) => (
                    <div className="settings-row" key={folder}>
                      <span className="settings-row-icon">
                        <Icon name="layers" size={13} />
                      </span>
                      <div className="settings-row-body">
                        <div className="settings-row-title mono">{folder}</div>
                        <div className="hint">created even when empty</div>
                      </div>
                      <button
                        className="btn sm ghost"
                        onClick={() => patchHouse({ forceFolders: settings.house.forceFolders.filter((item) => item !== folder) })}
                        type="button"
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : null}

          {section === "folders" ? (
            <>
              <h3 className="settings-h">Folders you have been in</h3>
              <p className="hint">
                The last few folders you opened, kept on this machine so tomorrow starts where today stopped. Nothing is
                sent anywhere.
              </p>
              <div className="row wrap" style={{ gap: 6 }}>
                {recentFolders.length === 0 ? (
                  <span className="hint">No folders opened yet.</span>
                ) : (
                  recentFolders.map((folder) => (
                    <span className="tag" key={folder}>
                      <button
                        type="button"
                        className="btn sm ghost"
                        title={folder}
                        onClick={() => onOpenRecent?.(folder)}
                        style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }}
                      >
                        {folder}
                      </button>
                      <button
                        type="button"
                        className="btn sm ghost"
                        aria-label={`Forget ${folder}`}
                        onClick={() => onForgetRecent?.(folder)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <h3 className="settings-h">Leave these alone</h3>
              <p className="hint">
                A folder on this list is never planned, moved, renamed or pruned — the files stay visible in the list, but
                every planner skips them. Use it for a folder someone else curates, or a project that must not move.
              </p>
              <div className="row wrap" style={{ gap: 6 }}>
                <input
                  className="input sm grow"
                  placeholder="C:\Users\Sam\Client delivery"
                  value={path}
                  onChange={(event) => setPath(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || !path.trim()) return;
                    onExclude?.(path.trim());
                    setPath("");
                  }}
                />
                <button
                  className="btn sm"
                  type="button"
                  disabled={!path.trim()}
                  onClick={() => {
                    onExclude?.(path.trim());
                    setPath("");
                  }}
                >
                  <Icon name="plus" size={11} />
                  Exclude
                </button>
                {root ? (
                  <button className="btn sm ghost" type="button" onClick={() => onExclude?.(root)}>
                    <Icon name="folder" size={11} />
                    Exclude this folder
                  </button>
                ) : null}
              </div>
              <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                {excludedFolders.length === 0 ? (
                  <span className="hint">Nothing excluded.</span>
                ) : (
                  excludedFolders.map((folder) => (
                    <span className="tag" key={folder}>
                      <Icon name="eye" size={10} />
                      <span style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }} title={folder}>
                        {folder}
                      </span>
                      <button
                        type="button"
                        className="btn sm ghost"
                        aria-label={`Stop excluding ${folder}`}
                        onClick={() => onUnexclude?.(folder)}
                      >
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </>
          ) : null}

          {section === "data" ? (
            <>
              <h3 className="settings-h">Your learned data</h3>
              <p className="hint">
                Habits, protections, learned templates and these settings live on this machine only. Export them to move to a
                new computer — importing merges, it never wipes what is here.
              </p>
              <div className="row wrap" style={{ gap: 6 }}>
                <button className="btn sm" onClick={onExport} type="button">
                  <Icon name="download" size={11} />
                  Export all
                </button>
                <button className="btn sm" onClick={() => fileRef.current?.click()} type="button">
                  <Icon name="archive" size={11} />
                  Import…
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    void file.text().then((text) => onImport(text));
                    event.target.value = "";
                  }}
                />
                <span className="spacer" />
                <button
                  className="btn sm ghost"
                  onClick={() => onReset(false)}
                  type="button"
                  title="Forget habits and templates, keep protected folders"
                >
                  <Icon name="refresh" size={11} />
                  Forget what it learned
                </button>
                <button
                  className="btn sm ghost"
                  onClick={() => onReset(true)}
                  type="button"
                  title="Also remove every protected folder"
                >
                  <Icon name="trash" size={11} />
                  Reset everything
                </button>
              </div>
              <div className="settings-meta">
                <div>
                  <span className="hint">Protections</span>
                  <strong className="tnum">{userEntries.length}</strong>
                </div>
                <div>
                  <span className="hint">Learned templates</span>
                  <strong className="tnum">{learnable.length}</strong>
                </div>
                <div>
                  <span className="hint">Kept empty folders</span>
                  <strong className="tnum">{settings.empty.keep.length}</strong>
                </div>
                <div>
                  <span className="hint">Hidden insights</span>
                  <strong className="tnum">{Object.keys(settings.insights.dismissed).length}</strong>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="footbar">
        <Icon name="info" size={12} style={{ color: "var(--text-3)" }} />
        <span className="hint">
          One versioned record, written only when you change something. ArrangeIt works offline and sends nothing anywhere.
        </span>
      </div>
    </div>
  );
}
