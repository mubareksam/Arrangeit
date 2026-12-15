import { useMemo } from "react";
import { formatDate } from "../../lib/organizer/engine";
import type { LogEntry, LogKind, UndoRecord } from "../../lib/organizer/types";
import { Icon, type IconName } from "../Icon";
import { Badge, Empty } from "../ui";

const KIND_ICON: Record<LogKind, IconName> = {
  scan: "scan",
  arrange: "sort",
  duplicate: "duplicate",
  rename: "pencil",
  style: "folder",
  undo: "undo",
  error: "alert",
};

type Row =
  | { type: "action"; at: string; action: UndoRecord; key: string }
  | { type: "event"; at: string; entry: LogEntry; key: string };

/**
 * One timeline, newest first: every action that can be undone sits next to the
 * events that cannot (scans, dry runs, errors). An action that has been undone
 * stays in the list, struck out — History should not rewrite itself.
 */
export function LogTab({
  entries,
  actions,
  onUndo,
  onUndoLast,
  onClear,
}: {
  entries: LogEntry[];
  actions: UndoRecord[];
  onUndo: (record: UndoRecord) => void;
  onUndoLast: () => void;
  onClear: () => void;
}) {
  const rows = useMemo<Row[]>(() => {
    const actionRows: Row[] = actions.map((action) => ({
      type: "action",
      at: action.at ?? new Date().toISOString(),
      action,
      key: `action:${action.id}`,
    }));
    const eventRows: Row[] = entries
      .filter((entry) => !entry.actionId)
      .map((entry) => ({ type: "event", at: entry.at, entry, key: `event:${entry.id}` }));
    return [...actionRows, ...eventRows].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }, [actions, entries]);

  const undoable = actions.filter((action) => !action.undone && action.reversible !== false);
  const undoneCount = actions.filter((action) => action.undone).length;

  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">
          <Icon name="history" size={14} />
          History
        </span>
        <span className="panel-sub">
          · {actions.length} action{actions.length === 1 ? "" : "s"} · {entries.length} event{entries.length === 1 ? "" : "s"}
          {undoneCount > 0 ? ` · ${undoneCount} undone` : ""}
        </span>
        <span className="spacer" />
        <button
          className="btn sm"
          onClick={onUndoLast}
          disabled={undoable.length === 0}
          title={undoable.length > 0 ? `Undo: ${undoable[undoable.length - 1].label} (Ctrl+Z)` : "Nothing left to undo"}
        >
          <Icon name="undo" size={12} /> Undo last
        </button>
        <button className="btn sm ghost" onClick={onClear} disabled={rows.length === 0} title="Clear events and finished actions. Pending undo steps stay.">
          <Icon name="trash" size={12} /> Clear
        </button>
      </div>

      <div className="panel-body">
        {rows.length === 0 ? (
          <Empty
            icon="history"
            title="No history yet"
            hint="Every action lands here — moves, folder grouping, renames, deletes and style changes — with an Undo next to it."
          />
        ) : (
          rows.map((row) =>
            row.type === "action" ? (
              <div className="logrow action" key={row.key} data-undone={row.action.undone === true}>
                <span className="logkind">
                  <Icon name={KIND_ICON[row.action.kind]} size={12} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="logmsg">
                    {row.action.label}
                    {row.action.undone ? <span className="undone-tag">undone</span> : null}
                  </div>
                  {row.action.entries.length > 0 ? (
                    <div className="hint mono ellipsis" title={row.action.entries.join("\n")}>
                      {row.action.entries.slice(0, 3).join(" · ")}
                      {row.action.entries.length > 3 ? ` +${row.action.entries.length - 3}` : ""}
                    </div>
                  ) : null}
                  {row.action.note ? <div className="hint">{row.action.note}</div> : null}
                </div>
                <span className="hint tnum">{formatDate(row.at, true)}</span>
                <button
                  className="btn sm ghost"
                  onClick={() => onUndo(row.action)}
                  disabled={row.action.undone === true || row.action.reversible === false}
                  title={
                    row.action.undone
                      ? "Already undone"
                      : row.action.reversible === false
                        ? (row.action.note ?? "This one cannot be undone automatically")
                        : "Put it back"
                  }
                >
                  <Icon name="undo" size={11} />
                  {row.action.undone ? "Undone" : row.action.reversible === false ? "Recycle bin" : "Undo"}
                </button>
              </div>
            ) : (
              <div className="logrow" key={row.key}>
                <span className="logkind">
                  <Icon name={KIND_ICON[row.entry.kind]} size={12} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="logmsg">{row.entry.message}</div>
                  {row.entry.detail ? <div className="hint">{row.entry.detail}</div> : null}
                </div>
                <span className="hint tnum">{formatDate(row.at, true)}</span>
              </div>
            ),
          )
        )}
      </div>

      <div className="footbar">
        <Badge tone="ok">
          <Icon name="lock" size={10} /> deletion goes to the Recycle Bin
        </Badge>
        <span className="hint">Ctrl+Z undoes the last action</span>
        <span className="spacer" />
        <span className="hint">Nothing leaves your PC — every byte stays local.</span>
      </div>
    </div>
  );
}
