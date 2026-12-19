import { useMemo, useState } from "react";
import { humanBytes } from "../../lib/organizer/engine";
import {
  PROFESSIONS,
  PROFESSION_BY_ID,
  STRUCTURE_TEMPLATES,
  detectProfession,
  explainGuess,
  projectKey,
  structurePlan,
  templateById,
  yearOf,
  type TemplateStyle,
} from "../../lib/organizer/structures";
import { smartPlan } from "../../lib/organizer/smart";
import type { ArrangePlan } from "../../lib/organizer/engine";
import { runnableFolderMoves, type FolderGroup, type FolderMove, type FolderStrategy } from "../../lib/organizer/folders";
import { forgetHabits } from "../../lib/organizer/memory";
import { HOUSE_SHAPES, type HousePlan, type HouseShape } from "../../lib/organizer/house";
import type { EmptyFolder } from "../../lib/organizer/empty";
import { EmptyCard } from "./EmptyCard";
import { FoldCard } from "./FoldCard";
import type { ProjectCluster } from "../../lib/organizer/projects";
import {
  DEFAULT_SIZE_RANGES,
  DEFAULT_SMART_OPTIONS,
  type AppFile,
  type ArrangeItem,
  type ArrangeMode,
  type ArrangeRule,
  type ArrangeSummaryRow,
} from "../../lib/organizer/types";
import { Icon, type IconName } from "../Icon";
import { Badge, KindDot, Segmented, Toggle } from "../ui";

const MODES: { id: ArrangeMode; label: string; icon: IconName; hint: string }[] = [
  { id: "smart", label: "Smart", icon: "zap", hint: "Reads the files and decides — mixed work welcome" },
  { id: "profession", label: "Persona", icon: "layers", hint: "Real folder layouts for a specific job" },
  { id: "type", label: "Type", icon: "grid", hint: "Images, Audio, Documents…" },
  { id: "date", label: "Date", icon: "clock", hint: "Year, month or day buckets" },
  { id: "size", label: "Size", icon: "sliders", hint: "Tiny → Huge ranges" },
  { id: "similarity", label: "Similar", icon: "sparkles", hint: "Cluster look-alike names" },
  { id: "name", label: "Name", icon: "sort", hint: "Alphabetical folders" },
  { id: "ext", label: "Extension", icon: "file", hint: "One folder per extension" },
];

export interface ArrangePreset {
  id: string;
  label: string;
  patch: Partial<ArrangeRule>;
}

interface PlanGroup {
  folder: string;
  files: number;
  reason: string;
}

/** Folder tree with the reason each folder exists. */
function PlanTree({ groups, empty }: { groups: PlanGroup[]; empty: string }) {
  if (groups.length === 0) {
    return <div className="hint" style={{ padding: "14px 4px", textAlign: "center" }}>{empty}</div>;
  }
  return (
    <div className="plantree">
      {groups.map((group) => {
        const segments = group.folder.split("/");
        const leaf = segments.pop() ?? group.folder;
        const parent = segments.join(" / ");
        return (
          <div className="plantree-row" key={group.folder} data-depth={Math.min(2, group.folder.split("/").length - 1)}>
            <Icon name="folder" size={12} />
            <span className="plantree-path ellipsis" title={group.folder}>
              {parent ? <span className="plantree-parent">{parent} / </span> : null}
              <strong>{leaf}</strong>
            </span>
            <span className="plantree-reason ellipsis" title={group.reason}>
              {group.reason}
            </span>
            <span className="hint tnum">{group.files}</span>
          </div>
        );
      })}
    </div>
  );
}

interface KeptRowProps {
  bundles: { id: string; label: string; folder: string; files: number; reason: string; runnable?: boolean }[];
}

/**
 * Files that were pinned to the same folder because they only work together.
 * Shown as chips: the folder is in the tooltip, the point is the bundle.
 */
function KeptRow({ bundles }: KeptRowProps) {
  if (bundles.length === 0) return null;
  return (
    <div className="smart-kept">
      <span className="label">
        <Icon name="link" size={11} /> Kept together
      </span>
      {bundles.slice(0, 4).map((bundle) => (
        <span
          key={bundle.id}
          className="chip smart-bundle"
          data-kind={bundle.runnable ? "run" : "part"}
          title={`${bundle.reason}\n→ ${bundle.folder}\n${bundle.files} files move as one`}
        >
          <Icon name={bundle.runnable ? "play" : "layers"} size={9} />
          <span className="ellipsis">{bundle.label}</span>
          <span className="smart-bundle-dest">{bundle.folder.split("/").pop()}</span>
        </span>
      ))}
      {bundles.length > 4 ? <span className="hint">+{bundles.length - 4} more</span> : null}
    </div>
  );
}

export function ArrangeTab({
  rule,
  excludedCount = 0,
  setRule,
  items,
  summary,
  scope,
  setScope,
  onApply,
  onExport,
  busy,
  presets,
  onPreset,
  compact,
  files,
  plan,
  recursive,
  folderMoves,
  folderGroups,
  folderStrategy,
  onFolderStrategy,
  onOrganiseFolders,
  lastRun,
  onUndo,
  housePlan,
  houseShape,
  onHouseShape,
  root,
  houseVisible,
  onFoldHouse,
  relatedGroups,
  onShowRelated,
  empties,
  onRemoveEmpties,
  onReviewEmpties,
  busyEmpty,
}: {
  rule: ArrangeRule;
  /** Files skipped because their folder is on the exclude list. */
  excludedCount?: number;
  setRule: (next: ArrangeRule) => void;
  items: ArrangeItem[];
  summary: ArrangeSummaryRow[];
  scope: "selected" | "all";
  setScope: (scope: "selected" | "all") => void;
  onApply: () => void;
  onExport: () => void;
  busy: boolean;
  presets: ArrangePreset[];
  onPreset: (preset: ArrangePreset) => void;
  compact?: boolean;
  files: AppFile[];
  /** The reconciled plan: what reuses an existing folder, what merges, what is new. */
  plan: ArrangePlan;
  recursive: boolean;
  /** Planned moves of the folders themselves. */
  folderMoves: FolderMove[];
  /** The containers those moves create or join. */
  folderGroups: FolderGroup[];
  folderStrategy: FolderStrategy;
  onFolderStrategy: (strategy: FolderStrategy) => void;
  onOrganiseFolders: () => void;
  /** What the last real run did, so an empty plan still explains itself. */
  lastRun?: { count: number; folders: number; action: "move" | "copy"; emptied?: number } | null;
  onUndo: () => void;
  /** One folder, six areas: the plan that collapses the whole pile. */
  housePlan: HousePlan;
  /** The shape the house is being built in: one root, areas at the top, one level. */
  houseShape: HouseShape;
  onHouseShape: (shape: HouseShape) => void;
  /** The folder being arranged, for the empty-folder section. */
  root: string;
  /** False while browsing deeper inside the house — there is nothing to fold there. */
  houseVisible: boolean;
  onFoldHouse: () => void;
  /** v2.5 — files that belong together across folders. Suggestion only. */
  relatedGroups?: ProjectCluster[];
  onShowRelated?: (cluster: ProjectCluster) => void;
  /** Folders that hold nothing at any depth — the only ones worth suggesting. */
  empties?: EmptyFolder[];
  onRemoveEmpties?: (rels: string[]) => void;
  onReviewEmpties?: () => void;
  busyEmpty?: boolean;
}) {
  const patch = (next: Partial<ArrangeRule>) => setRule({ ...rule, ...next });
  const collisions = items.filter((i) => i.status === "collision").length;
  const totalBytes = items.reduce((sum, i) => sum + i.file.size, 0);
  const activeMode = MODES.find((mode) => mode.id === rule.mode)!;

  const toggleRange = (id: string) => {
    const has = rule.sizeRanges.some((range) => range.id === id);
    const next = has
      ? rule.sizeRanges.filter((range) => range.id !== id)
      : [...rule.sizeRanges, DEFAULT_SIZE_RANGES.find((range) => range.id === id)!];
    patch({ sizeRanges: next.length ? next : DEFAULT_SIZE_RANGES });
  };

  /* ---- profession ---- */

  const template = templateById(rule.structureId);
  const profession = PROFESSION_BY_ID[template.profession];
  const guess = useMemo(() => detectProfession(files), [files]);

  const recommendedStyle = useMemo<TemplateStyle>(() => {
    const projects = new Set(files.map((file) => projectKey(file)).filter(Boolean)).size;
    const years = new Set(files.map((file) => yearOf(file))).size;
    if (profession.id === "photographer") return "date-role";
    if (files.length >= 18 && projects >= 4) return "project-role";
    if (files.length >= 36 && years >= 3) return "role-year";
    return "role";
  }, [files, profession.id]);

  const professionPlan = useMemo(
    () => (rule.mode === "profession" ? structurePlan(files, rule.structureId) : null),
    [files, rule.mode, rule.structureId],
  );

  /* ---- smart ---- */

  // Habits live outside React state; the tick is what forces a re-plan after
  // "Forget" (and keeps the memo honest).
  const [habitTick, setHabitTick] = useState(0);
  const smart = useMemo(
    () => (rule.mode === "smart" ? smartPlan(files, rule.smart ?? DEFAULT_SMART_OPTIONS) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [files, rule.mode, rule.smart, habitTick],
  );
  const smartOptions = rule.smart ?? DEFAULT_SMART_OPTIONS;

  // The tree shows where files will *really* go: the reconciled plan, not the
  // structure's wish list. Existing folders keep their names (`02_Docs`), so the
  // preview cannot promise a folder that will not be created.
  const planGroups: PlanGroup[] = useMemo(() => {
    const wanted =
      professionPlan?.groups.map((group) => ({ folder: group.folder, files: group.files, reason: group.reason })) ??
      smart?.report.groups.map((group) => ({ folder: group.folder, files: group.files, reason: group.reason })) ??
      [];
    const reasonsByLeaf = new Map<string, string>();
    for (const group of wanted) {
      const leaf = group.folder.split("/").pop() ?? group.folder;
      if (!reasonsByLeaf.has(leaf.replace(/^\d+_/, "").toLowerCase())) {
        reasonsByLeaf.set(leaf.replace(/^\d+_/, "").toLowerCase(), group.reason);
      }
    }

    const counts = new Map<string, number>();
    for (const file of files) {
      const folder = plan.folders.get(file.id);
      if (!folder) continue;
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }

    return [...counts.entries()]
      .map(([folder, count]) => {
        const leaf = (folder.split("/").pop() ?? folder).replace(/^\d+_/, "").toLowerCase();
        return { folder, files: count, reason: reasonsByLeaf.get(leaf) ?? (rule.mode === "type" ? "matched by type" : "filed here") };
      })
      .sort((a, b) => a.folder.localeCompare(b.folder, undefined, { numeric: true }));
  }, [files, plan, professionPlan, rule.mode, smart]);

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">
          <Icon name="sort" size={14} />
          Arrange
        </span>
        <span className="panel-sub">· {activeMode.hint}</span>
        <span className="spacer" />
        <Segmented
          ariaLabel="Scope"
          value={scope}
          onChange={setScope}
          options={[
            { id: "selected", label: "Selected" },
            { id: "all", label: "All" },
          ]}
        />
      </div>

      <div className="panel-body">
        {items.length === 0 && lastRun && lastRun.count > 0 ? (
          <div className="runresult">
            <span className="runresult-ico" aria-hidden="true">
              <Icon name="check" size={13} strokeWidth={2.6} />
            </span>
            <span className="runresult-text">
              <strong>
                {lastRun.action === "move" ? "Moved" : "Copied"} {lastRun.count} file
                {lastRun.count === 1 ? "" : "s"} into {lastRun.folders} folder
                {lastRun.folders === 1 ? "" : "s"}
              </strong>
              <em>
                Nothing is left to file here. Turn on “Subfolders” or open a folder on the left to keep going.
              </em>
              {lastRun.emptied ? (
                <em className="runresult-note">
                  {lastRun.emptied} folder{lastRun.emptied === 1 ? "" : "s"} you arranged from {lastRun.emptied === 1 ? "is" : "are"} now
                  empty and kept — “Remove empties” below clears them.
                </em>
              ) : null}
            </span>
            <button className="btn sm ghost" onClick={onUndo} title="Undo this run (Ctrl+Z)">
              <Icon name="undo" size={12} /> Undo
            </button>
          </div>
        ) : null}

        <div className="pad stack">
          <div className="modes" role="group" aria-label="Arrange by">
            {MODES.map((mode) => (
              <button
                key={mode.id}
                className="mode"
                data-highlight={mode.id === "smart" || mode.id === "profession"}
                aria-pressed={rule.mode === mode.id}
                onClick={() => patch({ mode: mode.id })}
                title={mode.hint}
              >
                <Icon name={mode.icon} size={15} />
                {mode.label}
              </button>
            ))}
          </div>

          <div className="row wrap" style={{ gap: 5 }}>
            <span className="label" style={{ marginRight: 3 }}>
              Presets
            </span>
            {presets.map((preset) => (
              <button key={preset.id} className="chip" onClick={() => onPreset(preset)}>
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {rule.mode === "smart" && smart ? (
          <div className="persona smart">
            <div className="persona-head">
              <span className="smart-orb" aria-hidden="true">
                <Icon name="zap" size={13} />
              </span>
              <span className="persona-text">
                <strong>{smart.report.headline}</strong>
                <em>{smart.report.notes[0]}</em>
              </span>
              <span className="spacer" />
              <span className="smart-conf" title="How much of the folder the analysis explains">
                <span className="smart-meter">
                  <i style={{ width: `${smart.report.confidence}%` }} />
                </span>
                {smart.report.confidence}% confident
              </span>
            </div>

            {smart.report.confidenceParts.length > 0 ? (
              <div className="smart-breakdown">
                <span className="label">Why {smart.report.confidence} %</span>
                <span className="hint">
                  {smart.report.confidenceParts.join(" · ")} · capped at 97 so it never claims certainty
                </span>
              </div>
            ) : null}

            {smart.report.disciplines.length > 0 ? (
              <div className="persona-variants smart-disciplines">
                <span className="label">Detected</span>
                {smart.report.disciplines.map((discipline) => (
                  <button
                    key={discipline.id}
                    className="chip"
                    data-active={discipline.id === guess.profession.id}
                    title={`${discipline.label} · ${discipline.files} files`}
                    onClick={() =>
                      patch({ mode: "profession", structureId: `${discipline.id}:${recommendedStyle}` })
                    }
                  >
                    <Icon name="layers" size={10} />
                    {discipline.label}
                    <span className="tnum">{discipline.share}%</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="smart-notes">
              {smart.report.notes.map((note) => (
                <span key={note} className="hint">
                  <Icon name="check" size={10} /> {note}
                </span>
              ))}
            </div>

            {smart.report.habits.length > 0 ? (
              <div className="smart-kept smart-habits">
                <span className="label">
                  <Icon name="star" size={11} /> Your habits
                </span>
                <span className="hint ellipsis">
                  {smart.report.habits.length} file{smart.report.habits.length === 1 ? "" : "s"} filed where you usually
                  put them — {[...new Set(smart.report.habits.map((habit) => habit.folder))].slice(0, 2).join(", ")}
                </span>
                <span className="spacer" />
                <button
                  className="chip"
                  title="Forget every remembered destination — the rules take over again"
                  onClick={() => {
                    forgetHabits();
                    setHabitTick((tick) => tick + 1);
                  }}
                >
                  Forget
                </button>
              </div>
            ) : null}

            <KeptRow bundles={smart.report.keptTogether} />

            <div className="row wrap" style={{ gap: 12 }}>
              <Toggle
                checked={smartOptions.splitDisciplines}
                onChange={(splitDisciplines) => patch({ smart: { ...smartOptions, splitDisciplines } })}
                label="Split mixed work"
                hint="Design and video in one folder → separate top-level folders"
              />
              <Toggle
                checked={smartOptions.projectFolders}
                onChange={(projectFolders) => patch({ smart: { ...smartOptions, projectFolders } })}
                label="Project folders"
                hint="Group files that share a name stem"
              />
              <Toggle
                checked={smartOptions.yearArchive}
                onChange={(yearArchive) => patch({ smart: { ...smartOptions, yearArchive } })}
                label="Year archive"
                hint="Add a year folder when files span several years"
              />
              <Toggle
                checked={smartOptions.keepTogether}
                onChange={(keepTogether) => patch({ smart: { ...smartOptions, keepTogether } })}
                label="Keep programs together"
                hint="An .exe stays with its .dll, .obj and config; a RAW photo stays with its sidecar"
              />
            </div>

            <PlanTree
              groups={planGroups}
              empty={files.length === 0 ? "Scan a folder — Smart needs files to read." : "Nothing to plan with these settings."}
            />
          </div>
        ) : null}

        {rule.mode === "profession" ? (
          <div className="persona">
            <div className="persona-head">
              <span className="label">Who is this folder for?</span>
              <span className="hint ellipsis">{explainGuess(guess)}</span>
              <span className="spacer" />
              {guess.confidence > 0 ? (
                <button
                  className="btn sm"
                  onClick={() =>
                    patch({ mode: "profession", structureId: `${guess.profession.id}:${recommendedStyle}` })
                  }
                  title="Apply the detected profession and the template that fits these files"
                >
                  <Icon name="sparkles" size={12} /> Use {guess.profession.label} · {guess.confidence}%
                </button>
              ) : null}
            </div>

            <div className="persona-grid">
              {PROFESSIONS.map((entry) => {
                const isActive = entry.id === profession.id;
                return (
                  <button
                    key={entry.id}
                    className="persona-card"
                    aria-pressed={isActive}
                    onClick={() => patch({ structureId: `${entry.id}:${template.style}` })}
                    title={entry.blurb}
                  >
                    <span className="persona-ico">
                      <Icon name={entry.icon as IconName} size={14} />
                    </span>
                    <span className="persona-text">
                      <strong>{entry.label}</strong>
                      <em>{entry.blurb}</em>
                    </span>
                    {guess.confidence > 0 && guess.profession.id === entry.id ? <span className="persona-flag">auto</span> : null}
                  </button>
                );
              })}
              <button
                className="persona-card persona-smart"
                aria-pressed={false}
                onClick={() => patch({ mode: "smart" })}
                title="Let ArrangeIt decide — including mixed and unknown fields"
              >
                <span className="persona-ico">
                  <Icon name="zap" size={14} />
                </span>
                <span className="persona-text">
                  <strong>Not listed? Smart</strong>
                  <em>Reads the files and builds the right structure for any field.</em>
                </span>
              </button>
            </div>

            <div className="persona-variants" role="group" aria-label="Folder structure">
              <span className="label">Structure</span>
              {STRUCTURE_TEMPLATES.filter((entry) => entry.profession === profession.id).map((entry) => (
                <button
                  key={entry.id}
                  className="chip"
                  data-active={entry.id === template.id}
                  data-suggested={entry.id !== template.id && entry.style === recommendedStyle}
                  aria-pressed={entry.id === template.id}
                  onClick={() => patch({ structureId: entry.id })}
                  title={
                    entry.style === recommendedStyle
                      ? `${entry.description} — recommended for these files`
                      : entry.description
                  }
                >
                  {entry.label}
                  {entry.style === recommendedStyle ? <span className="rec">★</span> : null}
                </button>
              ))}
              <span className="spacer" />
              <span className="hint tnum ellipsis" title={template.description}>
                {template.description}
              </span>
            </div>

            <PlanTree groups={planGroups} empty={files.length === 0 ? "Scan a folder to preview the structure." : "No files match this structure."} />

            <KeptRow bundles={professionPlan?.kept ?? []} />

            {(() => {
              const leftovers = planGroups.filter((group) => /(^|\/)Other$/.test(group.folder)).reduce((sum, group) => sum + group.files, 0);
              if (leftovers === 0) return null;
              return (
                <button className="hint hint-action" onClick={() => patch({ mode: "smart" })}>
                  <Icon name="zap" size={11} />
                  {leftovers} file{leftovers === 1 ? "" : "s"} don’t belong to this profession — Smart would place them by
                  discipline instead of dumping them in Other.
                </button>
              );
            })()}
          </div>
        ) : null}

        <div className="house">
          <div className="house-head">
            <span className="label">
              <Icon name="folder" size={11} /> This run&rsquo;s folders
            </span>
            <span className="spacer" />
            <button
              className="chip"
              data-active={rule.reuseExisting !== false}
              aria-pressed={rule.reuseExisting !== false}
              title="Write into folders that already exist instead of creating a second one with the same meaning"
              onClick={() => patch({ reuseExisting: rule.reuseExisting === false })}
            >
              Reuse
            </button>
            <button
              className="chip"
              data-active={rule.mergeDuplicates !== false}
              aria-pressed={rule.mergeDuplicates !== false}
              title="Collapse folders that mean the same thing into one, and send the emptied ones to the Recycle Bin"
              onClick={() => patch({ mergeDuplicates: rule.mergeDuplicates === false })}
            >
              Merge
            </button>
            <button
              className="chip"
              data-active={rule.protectSystem !== false}
              aria-pressed={rule.protectSystem !== false}
              title="Windows files, drivers, page files, .git and node_modules are never moved"
              onClick={() => patch({ protectSystem: rule.protectSystem === false })}
            >
              Protect
            </button>
            <button
              className="chip"
              data-active={rule.cleanupEmptied === true}
              aria-pressed={rule.cleanupEmptied === true}
              title="Send the folders this run empties to the Recycle Bin. Off by default — a folder you made is structure, and a deleted directory is not something Ctrl+Z brings back."
              onClick={() => patch({ cleanupEmptied: rule.cleanupEmptied !== true })}
            >
              Remove empties
            </button>
            <button
              className="chip"
              data-active={rule.respectFolders !== false}
              aria-pressed={rule.respectFolders !== false}
              title="Never pull a collection apart: files inside a folder that already has subfolders stay with it (SFX/{typo,fx,booms} is left whole)"
              onClick={() => patch({ respectFolders: rule.respectFolders === false })}
            >
              Respect folders
            </button>
          </div>

          <div className="house-body">
            {plan.reuse.length === 0 && plan.merges.length === 0 && plan.created.length === 0 && plan.protectedFiles.length === 0 ? (
              <span className="hint">Nothing on disk yet — this run lays the first folders out.</span>
            ) : null}

            {plan.reuse.length > 0 ? (
              <div className="house-row">
                <span className="house-tag reuse">Reuses</span>
                {plan.reuse.slice(0, 4).map((note) => (
                  <span key={`${note.from}→${note.to}`} className="house-chip" title={`“${note.from}” → “${note.to}” · ${note.reason}`}>
                    <span className="ellipsis">{note.to}</span>
                    {note.files > 0 ? <b>{note.files}</b> : null}
                  </span>
                ))}
                {plan.reuse.length > 4 ? <span className="hint">+{plan.reuse.length - 4}</span> : null}
              </div>
            ) : null}

            {plan.merges.length > 0 ? (
              <div className="house-row">
                <span className="house-tag merge">Merges</span>
                {plan.merges.slice(0, 3).map((merge) => (
                  <span
                    key={merge.keeper}
                    className="house-chip"
                    title={`${merge.sources.map((source) => source.rel).join(", ")} → ${merge.keeper}`}
                  >
                    <span className="ellipsis">{merge.keeper}</span>
                    <b>−{merge.sources.length}</b>
                  </span>
                ))}
                <span className="hint">
                  {plan.prunable.length} emptied folder{plan.prunable.length === 1 ? "" : "s"} → Recycle Bin
                </span>
              </div>
            ) : null}

            {plan.created.length > 0 ? (
              <div className="house-row">
                <span className="house-tag new">New</span>
                {plan.created.slice(0, 5).map((folder) => (
                  <span key={folder} className="house-chip plain">
                    <span className="ellipsis">{folder}</span>
                  </span>
                ))}
                {plan.created.length > 5 ? <span className="hint">+{plan.created.length - 5}</span> : null}
              </div>
            ) : null}

            {plan.keptInFolders.length > 0 ? (
              <div className="house-row">
                <span className="house-tag keep">Kept whole</span>
                <span className="hint ellipsis">
                  {plan.keptInFolders.length} file{plan.keptInFolders.length === 1 ? "" : "s"} stay inside their own folder
                  {[...new Set(plan.keptInFolders.map((entry) => entry.folder))].slice(0, 3).map((folder) => ` · ${folder}`)}
                </span>
              </div>
            ) : null}

            {plan.protectedFiles.length > 0 ? (
              <div className="house-row">
                <span className="house-tag safe">Left alone</span>
                <span className="hint ellipsis" title={plan.protectedFiles.map((entry) => `${entry.file.name} — ${entry.reason}`).join("\n")}>
                  {plan.protectedFiles.length} file{plan.protectedFiles.length === 1 ? "" : "s"} kept exactly where they are
                  — system files and folders you protected
                </span>
              </div>
            ) : null}

            {plan.earnedFolders.length > 0 || plan.skippedFolders.length > 0 ? (
              <div className="house-row">
                <span className="house-tag new">Will create {plan.earnedFolders.length}</span>
                {plan.earnedFolders.slice(0, 4).map((earned) => (
                  <span key={earned.folder} className="house-chip plain" title={earned.reason}>
                    <span className="ellipsis">{earned.folder}</span>
                    <b>{earned.files}</b>
                  </span>
                ))}
                {plan.skippedFolders.length > 0 ? (
                  <span
                    className="hint ellipsis"
                    title={plan.skippedFolders.map((entry) => `${entry.folder} — ${entry.reason}`).join("\n")}
                  >
                    Skipped (empty) {plan.skippedFolders.length} — a folder only earns a place when something lands in it
                  </span>
                ) : null}
              </div>
            ) : null}

            {plan.reuse.length > 0 && plan.created.length > 0 ? (
              <span className="hint">
                {plan.created.length} new folder{plan.created.length === 1 ? "" : "s"} for {plan.items.length + plan.protectedFiles.length}{" "}
                file{plan.items.length + plan.protectedFiles.length === 1 ? "" : "s"} — everything else joins work you already did.
              </span>
            ) : null}

            {!recursive && plan.merges.some((merge) => merge.moving === 0) ? (
              <button className="hint hint-action" onClick={() => patch({ mergeDuplicates: true })}>
                <Icon name="layers" size={11} /> Some duplicates still hold files — turn on “Subfolders” in the file list and
                ArrangeIt will consolidate them in one pass.
              </button>
            ) : null}
          </div>
        </div>

        {houseVisible ? (
          <>
            <div className="shaperow" role="group" aria-label="Folder structure">
              <span className="label">
                <Icon name="layers" size={11} /> Structure
              </span>
              {HOUSE_SHAPES.map((shape) => (
                <button
                  key={shape.id}
                  className="shape"
                  data-active={houseShape === shape.id}
                  aria-pressed={houseShape === shape.id}
                  onClick={() => onHouseShape(shape.id)}
                  title={shape.blurb}
                >
                  <strong>{shape.label}</strong>
                  <span className="shape-example mono">{shape.example}</span>
                </button>
              ))}
              <span className="spacer" />
              <span className="hint ellipsis">
                {HOUSE_SHAPES.find((shape) => shape.id === houseShape)?.blurb}
              </span>
            </div>
            <FoldCard plan={housePlan} busy={busy} dryRun={rule.dryRun} onFold={onFoldHouse} />
          </>
        ) : null}

        <EmptyCard
          empties={empties ?? []}
          busy={Boolean(busyEmpty)}
          root={root}
          onRemove={onRemoveEmpties}
          onReview={onReviewEmpties}
        />

        {relatedGroups && relatedGroups.length > 0 ? (
          <div className="relatedcard">
            <div className="foldcard-head">
              <span className="label">
                <Icon name="link" size={11} /> Related files
              </span>
              <span className="spacer" />
              <span className="fold-badge tnum">{relatedGroups.length}</span>
            </div>
            <div className="relatedcard-body">
              {relatedGroups.slice(0, 3).map((cluster) => (
                <div className="relatedrow" key={cluster.id}>
                  <span className="relatedrow-label">{cluster.label}</span>
                  <span className="hint ellipsis" title={cluster.reason}>
                    {cluster.files.length} files · {cluster.folders.length} folder
                    {cluster.folders.length === 1 ? "" : "s"} · {cluster.destination}
                  </span>
                  <button className="btn sm ghost" onClick={() => onShowRelated?.(cluster)}>
                    Show
                  </button>
                </div>
              ))}
              <span className="hint">
                Two independent signals or none: a shared word in the name, close dates, kindred file types. Nothing here
                moves on its own.
              </span>
            </div>
          </div>
        ) : null}

        <div className="folderplan">
          <div className="folderplan-head">
            <span className="label">
              <Icon name="folder" size={11} /> Folders
            </span>
            <span className="spacer" />
            <Segmented
              ariaLabel="Group folders"
              value={folderStrategy}
              onChange={(next) => onFolderStrategy(next as FolderStrategy)}
              options={[
                { id: "off", label: "Off" },
                { id: "similar", label: "Similar" },
                { id: "purpose", label: "Purpose" },
                { id: "kind", label: "Kind" },
                { id: "year", label: "Year" },
              ]}
            />
          </div>

          {folderStrategy === "off" ? (
            <span className="hint">
              Off — Arranging moves files, not folders. Turn this on to group related folders under one
              container: <em>sfx typo</em> + <em>sfx fx</em> + <em>sfx booms</em> → <b>SFX/</b>, or{" "}
              <em>foley</em> + <em>whooshes</em> → <b>Sound Effects/</b>.
            </span>
          ) : (
            <div className="folderplan-body">
              {folderGroups.length > 0 ? (
                <div className="folderplan-groups">
                  {folderGroups.slice(0, 3).map((group) => (
                    <span key={group.container} className="folderplan-group" title={group.reason}>
                      <Icon name="folder" size={11} />
                      <b className="ellipsis">{group.container}</b>
                      <span className="folderplan-group-count">
                        {group.members.length} folder{group.members.length === 1 ? "" : "s"} · {group.files}
                      </span>
                      {group.existing ? <span className="folderplan-badge">existing</span> : <span className="folderplan-badge new">new</span>}
                    </span>
                  ))}
                  {folderGroups.length > 3 ? <span className="hint">+{folderGroups.length - 3} more containers</span> : null}
                </div>
              ) : null}

              {folderMoves.length === 0 ? (
                <span className="hint">
                  No folders to group here — nothing at the top level qualifies for “{folderStrategy}”.
                </span>
              ) : (
                folderMoves.slice(0, 6).map((move) => (
                  <div key={move.from} className="folderplan-row" data-skip={move.status !== "ok" || undefined}>
                    <Icon name={move.status === "ok" ? "folder" : "info"} size={11} />
                    <span className="folderplan-name ellipsis" title={move.from}>
                      {move.from}
                    </span>
                    <span className="folderplan-arrow">{move.status === "ok" ? "→" : "·"}</span>
                    <span className="folderplan-target ellipsis" title={move.status === "ok" ? move.target : move.skip}>
                      {move.status === "ok" ? move.target : (move.skip ?? "stays put")}
                    </span>
                    <span className="folderplan-count tnum">{move.files > 0 ? move.files : ""}</span>
                  </div>
                ))
              )}
              {folderMoves.length > 6 ? <span className="hint">+{folderMoves.length - 6} more</span> : null}

              <div className="folderplan-foot">
                <button
                  className="btn primary sm"
                  disabled={busy || runnableFolderMoves(folderMoves).length === 0}
                  onClick={onOrganiseFolders}
                >
                  <Icon name="folder" size={12} />
                  {rule.dryRun ? "Dry run" : "Organise"} {runnableFolderMoves(folderMoves).length} folder
                  {runnableFolderMoves(folderMoves).length === 1 ? "" : "s"}
                </button>
                <span className="hint ellipsis">
                  Folders the arrange plan writes into stay where they are. Ctrl+Z moves them back.
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="settings">
          {rule.mode === "date" ? (
            <>
              <span className="label">Group by</span>
              <Segmented
                ariaLabel="Date granularity"
                value={rule.dateGranularity}
                onChange={(dateGranularity) => patch({ dateGranularity })}
                options={[
                  { id: "year", label: "Year" },
                  { id: "month", label: "Month" },
                  { id: "day", label: "Day" },
                ]}
              />
            </>
          ) : null}

          {rule.mode === "size" ? (
            <>
              <span className="label">Ranges</span>
              {DEFAULT_SIZE_RANGES.map((range) => {
                const on = rule.sizeRanges.some((item) => item.id === range.id);
                return (
                  <button key={range.id} className="chip" data-active={on} onClick={() => toggleRange(range.id)}>
                    {range.label.split("(")[0].trim()}
                  </button>
                );
              })}
            </>
          ) : null}

          {rule.mode === "similarity" ? (
            <>
              <span className="label">Threshold</span>
              <input
                type="range"
                min={50}
                max={100}
                value={rule.similarityThreshold}
                onChange={(e) => patch({ similarityThreshold: Number(e.target.value) })}
                aria-label="Similarity threshold"
                style={{ width: 128, accentColor: "var(--accent)" }}
              />
              <Badge>{rule.similarityThreshold}%</Badge>
            </>
          ) : null}

          <span className="spacer" />

          <span className="label">Action</span>
          <Segmented
            ariaLabel="Action"
            value={rule.action}
            onChange={(action) => patch({ action })}
            options={[
              { id: "move", label: "Move" },
              { id: "copy", label: "Copy" },
            ]}
          />
          <Toggle checked={rule.dryRun} onChange={(dryRun) => patch({ dryRun })} label="Dry run" hint="Preview only — nothing is written" />
        </div>

        <table className="table">
          <thead>
            <tr>
              <th>Target folder</th>
              <th className="num">Files</th>
              <th className="num">Size</th>
            </tr>
          </thead>
          <tbody>
            {summary.length === 0 ? (
              <tr>
                <td colSpan={3} style={{ color: "var(--text-3)", padding: "18px 12px", textAlign: "center" }}>
                  {items.length === 0
                    ? lastRun && lastRun.count > 0
                      ? "Everything is filed — nothing left to move."
                      : "Select files to build a plan."
                    : "Pick a rule to build a plan."}
                </td>
              </tr>
            ) : (
              summary.map((row) => {
                const segments = row.folder.split("/");
                const leaf = segments.pop() ?? row.folder;
                const parent = segments.join(" / ");
                return (
                  <tr key={row.folder}>
                    <td>
                      <span className="target">
                        <span className="folder-ico">
                          <Icon name="folder" size={13} />
                        </span>
                        <span className="ellipsis" title={row.folder}>
                          {parent ? <span className="target-parent">{parent} / </span> : null}
                          {leaf}
                        </span>
                        {row.kinds.map((kind) => (
                          <KindDot key={kind} kind={kind} />
                        ))}
                        {row.status === "collision" ? <Badge tone="warn">clash</Badge> : null}
                      </span>
                    </td>
                    <td className="num">{row.count}</td>
                    <td className="num">{humanBytes(row.bytes)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        {items.length > 0 && !compact ? (
          <>
            <div className="divider" />
            <div className="plan-sample">
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 4 }}>
                <span className="label">Sample moves</span>
                <button className="btn sm ghost" onClick={onExport}>
                  <Icon name="download" size={12} /> CSV
                </button>
              </div>
              {items.slice(0, 6).map((item) => (
                <div className="sample-row" key={item.file.id}>
                  <KindDot kind={item.file.kind} />
                  <span className="mono ellipsis" style={{ flex: "1 1 auto", minWidth: 0 }}>
                    {item.file.name}
                  </span>
                  <Icon name="arrowRight" size={11} style={{ color: "var(--text-3)" }} />
                  <span className="mono ellipsis" style={{ maxWidth: "44%", color: "var(--accent)" }}>
                    {item.targetFolder}
                  </span>
                </div>
              ))}
              {items.length > 6 ? <div className="hint">+{items.length - 6} more</div> : null}
            </div>
          </>
        ) : null}
      </div>

      <div className="footbar">
        {collisions > 0 ? (
          <Badge tone="warn">{collisions} name clash</Badge>
        ) : items.length === 0 ? (
          <Badge tone="ok">nothing to move</Badge>
        ) : (
          <Badge tone="ok">plan ready</Badge>
        )}
        <span className="hint tnum">
          {items.length === 0
            ? lastRun && lastRun.count > 0
              ? "everything is filed"
              : "no plan yet"
            : `${items.length} file${items.length === 1 ? "" : "s"} · ${summary.length} folder${
                summary.length === 1 ? "" : "s"
              } · ${humanBytes(totalBytes)}`}
        </span>
        {excludedCount > 0 ? (
          <span className="hint" title="These folders are on the exclude list in Settings › Folders">
            <Icon name="eye" size={10} /> {excludedCount} excluded
          </span>
        ) : null}
        <span className="spacer" />
        <button className="btn primary" disabled={busy || items.length === 0} onClick={onApply}>
          {busy
            ? "Working…"
            : items.length === 0
              ? "Nothing to move"
              : rule.dryRun
                ? "Run dry run"
                : `${rule.action === "move" ? "Move" : "Copy"} ${items.length} files`}
        </button>
      </div>
    </div>
  );
}
