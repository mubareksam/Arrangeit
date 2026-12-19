/**
 * Compare two folders — the screen behind "are these the same thing?".
 *
 * It answers in the order a person asks: what do the folders themselves look
 * like (mirror, same content moved, one holds more), which files are on both
 * sides, and — the part that matters — which of those are *not* really the same
 * file even though the names agree. The keep-left / keep-right buttons produce
 * one plan, never a mutation, and name clashes are never in it.
 */

import { useMemo, useState } from "react";
import { folderName } from "../../lib/organizer/folderkind";
import {
  FOLDER_VERDICT_META,
  VERDICT_META,
  normalizeRoot,
  sameRoot,
  type ComparePlan,
  type CompareReport,
  type CompareSide,
  type FilePair,
  type PairVerdict,
} from "../../lib/organizer/compare";
import { humanBytes } from "../../lib/organizer/engine";
import type { FolderEntry } from "../../lib/organizer/bridge";
import { Icon } from "../Icon";
import { Badge, Empty, Spinner, Stat, Toggle } from "../ui";

type Filter = "all" | PairVerdict;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Everything" },
  { id: "exact", label: "Identical" },
  { id: "same-content", label: "Same content" },
  { id: "probable", label: "Probable" },
  { id: "conflict", label: "Clashes" },
];

export function CompareTab({
  root,
  folders,
  recent = [],
  left,
  right,
  hashed,
  busy,
  report,
  analysable,
  plan,
  onLeft,
  onRight,
  onSwap,
  onBrowse,
  onHashed,
  onCompare,
  onKeep,
  onConfirm,
  onCancelPlan,
}: {
  root: string;
  folders: FolderEntry[];
  /** Folders opened recently — comparing yesterday's folder should be one click. */
  recent?: string[];
  left: string;
  right: string;
  hashed: boolean;
  busy: boolean;
  report: CompareReport | null;
  /** Enough is known to compare: both sides chosen. */
  analysable: boolean;
  plan: ComparePlan | null;
  onLeft: (path: string) => void;
  onRight: (path: string) => void;
  onSwap: () => void;
  /** Desktop folder picker, for a folder outside the scanned tree. */
  onBrowse: (side: CompareSide) => void;
  onHashed: (value: boolean) => void;
  onCompare: () => void;
  onKeep: (side: CompareSide) => void;
  onConfirm: () => void;
  onCancelPlan: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");

  /**
   * The folders on offer, plus whatever is actually chosen.
   *
   * A `<select>` shows the first option whenever its `value` matches none, so a
   * browsed folder that is not in this list used to make the field display a
   * *different* folder than the one the app would compare. Every chosen path is
   * therefore an option, and matching is done on the normalised spelling so
   * `C:\Backup\` and `C:\Backup` are one folder, not two.
   */
  const paths = useMemo(() => {
    const rows: { path: string; label: string; key: string }[] = [];
    const seen = new Set<string>();
    const add = (path: string, label: string): void => {
      const clean = normalizeRoot(path);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ path: clean, label, key });
    };

    const label = (path: string, tag?: string): string => {
      const clean = normalizeRoot(path);
      return `${folderName(clean) || clean}${tag ? `  ·  ${tag}` : ""}  —  ${clean}`;
    };

    if (root) add(root, label(root, "this folder"));
    for (const folder of folders) add(folder.path, label(folder.path));
    for (const folder of recent) add(folder, label(folder, "recent"));
    // Anything already chosen must be visible, even when it came from the picker
    // and sits outside the scanned tree.
    for (const chosen of [left, right]) if (chosen) add(chosen, label(chosen, "chosen"));

    return rows;
  }, [folders, left, recent, right, root]);

  /** The option that represents this folder — never a near-miss, never blank. */
  const optionFor = (path: string): string => {
    if (!path) return "";
    const key = normalizeRoot(path).toLowerCase();
    return paths.find((row) => row.key === key)?.path ?? "";
  };

  const leftValue = optionFor(left);
  const rightValue = optionFor(right);
  const bothChosen = Boolean(left && right);
  const identical = bothChosen && sameRoot(left, right);

  const pairs = useMemo(() => {
    if (!report) return [];
    if (filter === "all") return report.pairs;
    return report.pairs.filter((pair) => pair.verdict === filter);
  }, [filter, report]);

  const counts = report?.stats;

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">
          <Icon name="compare" size={14} />
          Compare two folders
        </span>
        <span className="panel-sub">· is this a copy, or two different things?</span>
        <span className="spacer" />
        {busy ? (
          <Badge tone="accent">
            <Spinner />
            reading both sides…
          </Badge>
        ) : report ? (
          <Badge tone={report.stats.conflicts > 0 ? "danger" : "ok"}>
            {report.stats.conflicts > 0 ? `${report.stats.conflicts} need a look` : "nothing dangerous"}
          </Badge>
        ) : null}
      </div>

      <div className="comparebar">
        <div className="field grow">
          <span className="label">Left</span>
          <div className="row" style={{ gap: 4 }}>
            <select
              className="input sm grow"
              aria-label="Left folder"
              value={leftValue}
              onChange={(event) => onLeft(event.target.value)}
            >
              <option value="">Choose a folder…</option>
              {paths.map((row) => (
                <option key={`l-${row.key}`} value={row.path}>
                  {row.label}
                </option>
              ))}
            </select>
            <button
              className="btn sm ghost iconbtn"
              type="button"
              onClick={() => onBrowse("left")}
              title="Browse for any folder"
              aria-label="Browse for the left folder"
            >
              <Icon name="folder" size={12} />
            </button>
          </div>
          <PickedFolder path={left} />
        </div>

        <button
          className="btn sm ghost iconbtn"
          type="button"
          onClick={onSwap}
          title="Swap the two sides"
          aria-label="Swap the two sides"
        >
          <Icon name="refresh" size={12} />
        </button>

        <div className="field grow">
          <span className="label">Right</span>
          <div className="row" style={{ gap: 4 }}>
            <select
              className="input sm grow"
              aria-label="Right folder"
              value={rightValue}
              onChange={(event) => onRight(event.target.value)}
            >
              <option value="">Choose a folder…</option>
              {paths.map((row) => (
                <option key={`r-${row.key}`} value={row.path}>
                  {row.label}
                </option>
              ))}
            </select>
            <button
              className="btn sm ghost iconbtn"
              type="button"
              onClick={() => onBrowse("right")}
              title="Browse for any folder"
              aria-label="Browse for the right folder"
            >
              <Icon name="folder" size={12} />
            </button>
          </div>
          <PickedFolder path={right} />
        </div>

        <Toggle
          checked={hashed}
          onChange={onHashed}
          label="Read every file to compare content"
          hint="Hashes make 'identical' a fact instead of an educated guess. Slower on big folders."
        />

        <button
          className="btn primary sm"
          type="button"
          disabled={!analysable || busy || identical}
          title={identical ? "Pick two different folders" : undefined}
          onClick={onCompare}
        >
          <Icon name="compare" size={12} />
          Compare
        </button>
      </div>

      {identical ? (
        <p className="compare-warn" role="status">
          <Icon name="alert" size={12} />
          Left and right are the same folder. Pick a different one on either side — comparing a folder with itself
          always says "identical".
        </p>
      ) : null}

      <div className="panel-body">
        {!report ? (
          <Empty
            icon="compare"
            title={analysable ? "Ready when you are" : "Pick two folders"}
            hint={
              analysable
                ? "Compare reads both sides and tells you what is the same, what moved, and what only looks the same."
                : "Choose a folder on each side. Compare works on any two folders — a backup against the original, a download against a project."
            }
          />
        ) : (
          <>
            <div className="statstrip">
              <Stat value={report.stats.exact} label="IDENTICAL" />
              <Stat value={report.stats.sameContent} label="SAME CONTENT" />
              <Stat value={report.stats.probable} label="PROBABLE COPIES" />
              <Stat value={report.stats.conflicts} label="NAME CLASHES" />
              <Stat value={`${report.stats.leftOnly} / ${report.stats.rightOnly}`} label="ONE-SIDED L / R" />
            </div>

            <p className="compare-headline">{report.headline}</p>
            {!report.stats.hashed && hashed ? (
              <p className="hint" style={{ margin: "0 0 8px" }}>
                Neither side carries content hashes, so "same content" means same name and same size. Turn on{" "}
                <strong>Read every file</strong> and compare again for certainty.
              </p>
            ) : null}

            {report.folders.length > 0 ? (
              <section className="compare-section">
                <h3 className="compare-h">
                  <Icon name="folder" size={12} /> The folders themselves
                </h3>
                <ul className="folder-matches">
                  {report.folders.map((folder) => {
                    const meta = FOLDER_VERDICT_META[folder.verdict];
                    return (
                      <li className="folder-match" key={folder.id}>
                        <span className="fm-side mono ellipsis" title={folder.left}>
                          {folder.left}
                        </span>
                        <Icon name="arrowRight" size={11} />
                        <span className="fm-side mono ellipsis" title={folder.right}>
                          {folder.right}
                        </span>
                        <span className="spacer" />
                        <span className="hint">{folder.note}</span>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            <section className="compare-section">
              <div className="compare-hrow">
                <h3 className="compare-h">
                  <Icon name="duplicate" size={12} /> Files on both sides
                </h3>
                <span className="spacer" />
                <div className="filterbar" role="group" aria-label="Filter by verdict">
                  {FILTERS.map((entry) => {
                    const count =
                      entry.id === "all"
                        ? report.pairs.length
                        : report.pairs.filter((pair) => pair.verdict === entry.id).length;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className="chip"
                        data-active={filter === entry.id}
                        onClick={() => setFilter(entry.id)}
                      >
                        {entry.label}
                        <span className="tnum">{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {report.pairs.length === 0 ? (
                <Empty
                  icon="check"
                  title="Nothing is on both sides"
                  hint="Every file in these folders is one-sided — they are not copies of each other."
                />
              ) : pairs.length === 0 ? (
                <Empty icon="check" title="Nothing with that verdict" hint="Switch back to Everything to see the rest." />
              ) : (
                <ul className="pairlist">
                  {pairs.slice(0, 400).map((pair) => (
                    <PairRow key={pair.id} pair={pair} />
                  ))}
                </ul>
              )}
              {pairs.length > 400 ? (
                <p className="hint" style={{ marginTop: 6 }}>
                  Showing the first 400 of {pairs.length}. The plan below still covers all of them.
                </p>
              ) : null}
            </section>

            {counts ? (
              <div className="keepbar">
                <div className="keepbar-text">
                  <strong>Keep left</strong> recycles {report.pairs.length - report.stats.conflicts} file
                  {report.pairs.length - report.stats.conflicts === 1 ? "" : "s"} on the right ({humanBytes(counts.reclaimableKeepLeft)});{" "}
                  <strong>keep right</strong> does the same on the left ({humanBytes(counts.reclaimableKeepRight)}). Name
                  clashes are never included.
                </div>
                <button
                  className="btn sm"
                  type="button"
                  disabled={counts.exact + counts.sameContent + counts.probable === 0}
                  onClick={() => onKeep("left")}
                >
                  Keep left
                </button>
                <button
                  className="btn sm"
                  type="button"
                  disabled={counts.exact + counts.sameContent + counts.probable === 0}
                  onClick={() => onKeep("right")}
                >
                  Keep right
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>

      {plan ? (
        <div className="planpreview" role="dialog" aria-modal="false" aria-label="Preview the comparison plan">
          <div className="planpreview-head">
            <Icon name="trash" size={13} />
            <strong>
              Keep {plan.side} — {plan.removals.length} file{plan.removals.length === 1 ? "" : "s"} to the Recycle Bin
            </strong>
            <span className="spacer" />
            <span className="mono">{humanBytes(plan.bytes)}</span>
          </div>
          <ul className="planpreview-list">
            {plan.removals.slice(0, 6).map((file) => (
              <li key={file.id} className="mono ellipsis" title={file.path}>
                {file.path}
              </li>
            ))}
            {plan.removals.length > 6 ? <li className="hint">…and {plan.removals.length - 6} more</li> : null}
          </ul>
          <p className="hint" style={{ margin: 0 }}>
            {plan.kept.length} file{plan.kept.length === 1 ? "" : "s"} stay on the {plan.side}. Everything is one undo
            (Ctrl+Z) away{plan.skippedConflicts > 0 ? `, and the ${plan.skippedConflicts} name clash${plan.skippedConflicts === 1 ? "" : "es"} are left alone` : ""}.
          </p>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn primary sm" type="button" onClick={onConfirm}>
              <Icon name="trash" size={11} />
              Recycle them
            </button>
            <button className="btn sm ghost" type="button" onClick={onCancelPlan}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PairRow({ pair }: { pair: FilePair }) {
  const meta = VERDICT_META[pair.verdict];
  return (
    <li className={`pairrow verdict-${pair.verdict}`}>
      <div className="pair-names">
        <span className="mono ellipsis" title={pair.left.path}>
          {pair.leftFolder ? `${pair.leftFolder}/` : ""}
          {pair.left.name}
        </span>
        <Icon name="arrowRight" size={11} />
        <span className="mono ellipsis" title={pair.right.path}>
          {pair.rightFolder ? `${pair.rightFolder}/` : ""}
          {pair.right.name}
        </span>
      </div>
      <div className="pair-meta">
        {pair.rearranged ? (
          <span className="pair-moved" title="The copy sits in a different folder on the right">
            <Icon name="folder" size={10} /> moved
          </span>
        ) : null}
        <span className="pair-why">{pair.reasons.map((reason) => reason.text).join(" · ")}</span>
        <span className="pair-size mono">{humanBytes(pair.right.size)}</span>
        <Badge tone={meta.tone}>
          {meta.label} {pair.confidence}%
        </Badge>
      </div>
    </li>
  );
}

/**
 * The folder that is actually selected, said plainly.
 *
 * A dropdown clips its text at the end, which is exactly where a folder's own
 * name lives — so a long path could be selected and still show nothing the eye
 * can use. This line leads with the name and keeps the path in the title.
 */
function PickedFolder({ path }: { path: string }) {
  if (!path) {
    return (
      <span className="picked" data-empty="true">
        <span className="hint">Nothing chosen yet</span>
      </span>
    );
  }
  const clean = normalizeRoot(path);
  return (
    <span className="picked" title={clean}>
      <Icon name="check" size={11} />
      <strong className="ellipsis">{folderName(clean)}</strong>
      <span className="mono ellipsis">{clean}</span>
    </span>
  );
}
