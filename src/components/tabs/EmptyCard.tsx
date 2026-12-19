/**
 * Empty folders, as their own section of the Arrange tab.
 *
 * Removing junk folders used to live behind a button in Settings and an insight,
 * which meant a person who never opened either never found it. It belongs next to
 * the arranging controls, because an empty folder is the one thing arranging
 * leaves behind: you move the files out, and the husk stays.
 *
 * Nothing here is automatic and nothing is deleted outright — a folder goes to
 * the Recycle Bin in one undoable action, and "Review" is still there for the
 * careful path.
 */

import { Icon } from "../Icon";
import type { EmptyFolder } from "../../lib/organizer/empty";
import { Badge } from "../ui";

export function EmptyCard({
  empties,
  busy,
  root,
  onRemove,
  onReview,
  limit = 6,
}: {
  empties: EmptyFolder[];
  busy: boolean;
  root: string;
  onRemove?: (rels: string[]) => void;
  onReview?: () => void;
  limit?: number;
}) {
  if (!root) return null;

  const shown = empties.slice(0, limit);
  const rest = empties.length - shown.length;

  return (
    <div className="emptycard" data-empty={empties.length === 0 || undefined}>
      <div className="emptycard-head">
        <span className="label">
          <Icon name="folder" size={11} /> Empty folders
        </span>
        <span className="spacer" />
        {empties.length > 0 ? <Badge tone="accent">{empties.length}</Badge> : null}
        {empties.length > 0 && onReview ? (
          <button className="btn sm ghost" onClick={onReview} title="Open the full review — keep, remove or leave each one">
            Review
          </button>
        ) : null}
        {empties.length > 0 && onRemove ? (
          <button
            className="btn sm ghost"
            disabled={busy}
            onClick={() => onRemove(empties.map((folder) => folder.rel))}
            title="Send every one of these to the Recycle Bin as one action you can undo"
          >
            <Icon name="trash" size={11} />
            Remove all {empties.length}
          </button>
        ) : null}
      </div>

      {empties.length === 0 ? (
        <span className="hint emptycard-none">
          Nothing to clear — every folder here holds something, directly or further down.
        </span>
      ) : (
        <div className="emptycard-body">
          {shown.map((folder) => (
            <div className="emptyrow" key={folder.rel}>
              <Icon name="folder" size={11} />
              <span className="emptyrow-name ellipsis" title={folder.rel}>
                {folder.name}
              </span>
              <span className="emptyrow-path ellipsis" title={folder.rel}>
                {folder.rel.includes("/") ? folder.rel.slice(0, folder.rel.lastIndexOf("/")) : "top level"}
              </span>
              <span className="emptyrow-why ellipsis" title={folder.reason}>
                {folder.reason}
              </span>
              {onRemove ? (
                <button
                  className="btn sm ghost iconbtn"
                  disabled={busy}
                  onClick={() => onRemove([folder.rel])}
                  title={`Remove “${folder.name}” — it goes to the Recycle Bin`}
                  aria-label={`Remove ${folder.name}`}
                >
                  <Icon name="trash" size={11} />
                </button>
              ) : null}
            </div>
          ))}
          {rest > 0 ? (
            <button className="hint hint-action" onClick={onReview}>
              <Icon name="folder" size={11} /> and {rest} more — review them all
            </button>
          ) : null}
          <span className="hint">
            Folders you keep are never suggested again, and removals go to the Recycle Bin as one undoable action.
          </span>
        </div>
      )}
    </div>
  );
}
