/**
 * The preview a learned template gets before it is allowed to do anything.
 *
 * Two lists, because that is the whole promise of an earned folder: the folders
 * that will be created because something lands in them, and the folders the
 * template wanted that would have stayed empty.
 */

import { useRef } from "react";
import { Icon } from "./Icon";
import { useDialogFocus } from "../lib/useDialogFocus";
import { Badge, Spinner } from "./ui";
import type { StructureTemplate } from "../lib/organizer/templates";
import { describeTemplate } from "../lib/organizer/templates";

export interface TemplatePlanView {
  template: StructureTemplate;
  /** Folders the plan will create, with the number of files that earn them. */
  create: { folder: string; files: number }[];
  /** Folders the template suggested and the plan will not create. */
  skipped: { folder: string; reason: string }[];
  /** Files that will not move because the template cannot read them. */
  unmatched: number;
  moves: number;
  houseRoot?: string;
}

export function TemplatePreview({
  plan,
  busy,
  onApply,
  onClose,
}: {
  plan: TemplatePlanView | null;
  busy: boolean;
  onApply: () => void;
  onClose: () => void;
}) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  // Hooks cannot be behind the early return, so the guard is passed in instead.
  useDialogFocus(Boolean(plan), sheetRef, { onClose });
  if (!plan) return null;
  const { template } = plan;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div
        ref={sheetRef}
        className="tplpreview glass"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tplpreview-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="panel-head">
          <span className="panel-title" id="tplpreview-title">
            <Icon name="layers" size={14} />
            {template.name}
          </span>
          <span className="panel-sub">· {describeTemplate(template)}</span>
          <span className="spacer" />
          <Badge tone="accent">{Math.round(template.confidence * 100)} % match</Badge>
        </div>

        <p className="hint tplpreview-intro">
          Learned from {template.sampleCount} folder{template.sampleCount === 1 ? "" : "s"} of your own.{" "}
          {plan.houseRoot
            ? `Everything lands inside ${plan.houseRoot}/ — the house stays the only root.`
            : "Folders are created only where a file actually lands."}
        </p>

        <div className="tplpreview-cols">
          <div className="tplpreview-col">
            <div className="tplpreview-head">
              <Icon name="check" size={12} />
              Will create {plan.create.length}
            </div>
            <div className="tplpreview-list">
              {plan.create.length === 0 ? (
                <div className="hint">No new folders — everything matches one that exists.</div>
              ) : (
                plan.create.map((entry) => (
                  <div className="tplpreview-row" key={entry.folder}>
                    <span className="mono ellipsis" title={entry.folder}>
                      {entry.folder}
                    </span>
                    <span className="hint tnum">{entry.files} file{entry.files === 1 ? "" : "s"}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="tplpreview-col muted">
            <div className="tplpreview-head">
              <Icon name="close" size={12} />
              Skipped (empty) {plan.skipped.length}
            </div>
            <div className="tplpreview-list">
              {plan.skipped.length === 0 ? (
                <div className="hint">Nothing skipped.</div>
              ) : (
                plan.skipped.map((entry) => (
                  <div className="tplpreview-row" key={entry.folder}>
                    <span className="mono ellipsis" title={entry.folder}>
                      {entry.folder}
                    </span>
                    <span className="hint">{entry.reason}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="tplpreview-foot">
          <span className="hint">
            {plan.moves} file{plan.moves === 1 ? "" : "s"} will move
            {plan.unmatched > 0 ? ` · ${plan.unmatched} could not be read from their names and stay put` : ""} · nothing
            moves until you press the button, and Ctrl+Z puts it back.
          </span>
          <span className="spacer" />
          <button className="btn sm ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button className="btn sm" onClick={onApply} disabled={busy || plan.moves === 0} type="button">
            {busy ? <Spinner /> : <Icon name="play" size={11} />}
            Apply template
          </button>
        </div>
      </div>
    </div>
  );
}
