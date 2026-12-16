/**
 * The empty-folder review.
 *
 * Deliberately not a "clean up" button. Every folder is a row with its rating,
 * its reason, and three ways out — Keep, Remove, Leave for now — and Remove is a
 * plan the user confirms, executed as one undoable action.
 */

import { useEffect, useMemo, useState } from "react";
import { Icon } from "./Icon";
import { Badge } from "./ui";
import type { EmptyFolder } from "../lib/organizer/empty";

export function EmptyReview({
  open,
  root,
  folders,
  busy,
  onClose,
  onKeep,
  onRemove,
}: {
  open: boolean;
  root: string;
  folders: EmptyFolder[];
  busy: boolean;
  onClose: () => void;
  onKeep: (rels: string[]) => void;
  onRemove: (rels: string[]) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Every review starts with the suggestion checked — the safe default is the
  // one the user can un-tick, never a hidden one that removes things.
  useEffect(() => {
    if (!open) return;
    setSelected(new Set(folders.map((folder) => folder.rel)));
  }, [open, folders]);

  const chosen = useMemo(() => folders.filter((folder) => selected.has(folder.rel)), [folders, selected]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggle = (rel: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        className="emptyreview glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="emptyreview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="emptyreview-head">
          <span className="panel-title">
            <Icon name="folder" size={14} />
            Empty folders
          </span>
          <span className="panel-sub">· nothing inside, nothing below</span>
          <span className="spacer" />
          <Badge tone={folders.length > 0 ? "accent" : "ok"}>{folders.length} to review</Badge>
        </div>

        <p className="hint emptyreview-intro">
          These folders hold no files at any depth. Keep the ones that are deliberate — they are never suggested again.
          Removing sends them to the Recycle Bin as one action you can undo from History.
          {root ? <span className="mono"> · {root}</span> : null}
        </p>

        <div className="emptyreview-list">
          {folders.length === 0 ? (
            <div className="emptyreview-empty">
              <Icon name="check" size={14} /> Nothing left to review.
            </div>
          ) : (
            folders.map((folder) => (
              <label className="emptyreview-row" key={folder.rel}>
                <input type="checkbox" checked={selected.has(folder.rel)} onChange={() => toggle(folder.rel)} />
                <span className="emptyreview-icon">
                  <Icon name="folder" size={13} />
                </span>
                <span className="emptyreview-body">
                  <span className="emptyreview-title mono">{folder.rel}</span>
                  <span className="hint">{folder.reason}</span>
                </span>
                <span className="emptyreview-kind">{folder.depth > 1 ? "nested" : "top level"}</span>
              </label>
            ))
          )}
        </div>

        <div className="emptyreview-foot">
          <span className="hint">
            {chosen.length} selected · removal is one plan, and it asks before it deletes anything
          </span>
          <span className="spacer" />
          <button
            className="btn sm ghost"
            type="button"
            onClick={() => {
              onKeep(chosen.map((folder) => folder.rel));
              onClose();
            }}
            disabled={chosen.length === 0}
            title="Stop suggesting these folders"
          >
            <Icon name="shield" size={11} />
            Keep
          </button>
          <button
            className="btn sm danger"
            type="button"
            onClick={() => {
              onRemove(chosen.map((folder) => folder.rel));
              onClose();
            }}
            disabled={chosen.length === 0 || busy}
            title="Move these empty folders to the Recycle Bin (undoable)"
          >
            <Icon name="trash" size={11} />
            Remove {chosen.length > 0 ? chosen.length : ""} to Recycle Bin
          </button>
          <button className="btn sm" type="button" onClick={onClose}>
            Leave for now
          </button>
        </div>
      </div>
    </div>
  );
}
