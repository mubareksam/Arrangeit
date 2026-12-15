/**
 * The card that fixes the one thing grouping does not: 128 folders at the top.
 *
 * It shows the whole plan as a tree — the trunk, the six areas, the leaves that
 * earned a layer — so the promise ("one folder, and everything inside it") is
 * visible before anything moves.
 */

import { Icon } from "../Icon";
import type { HousePlan } from "../../lib/organizer/house";

const number = (value: number) => value.toLocaleString("en-US");

function size(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

export function FoldCard({
  plan,
  busy,
  dryRun,
  onFold,
}: {
  plan: HousePlan;
  busy: boolean;
  dryRun: boolean;
  onFold: () => void;
}) {
  const leaves = plan.areas.reduce((sum, area) => sum + area.leaves.length, 0);
  const stays = plan.stays.length;

  return (
    <div className="foldcard" data-empty={plan.moves.length === 0 || undefined}>
      <div className="foldcard-head">
        <span className="label">
          <Icon name="layers" size={11} /> The house
        </span>
        <span className="spacer" />
        <span className="fold-badge tnum">
          {plan.moves.length > 0 ? `${number(plan.before)} → ${number(plan.after)}` : `${plan.areas.length} areas`}
        </span>
      </div>

      {plan.moves.length === 0 ? (
        <div className="foldcard-body">
          <span className="hint">
            {plan.houseExists && plan.rootRel !== "" && plan.areas.length > 0
              ? `Built — everything at the top of this location lives in ${plan.areas.length} areas under ${plan.rootName}/.`
              : (plan.empty ?? "Nothing to fold.")}
          </span>
          {plan.areas.length > 0 ? (
            <div className="fold-tree">
              <div className="fold-trunk">
                <Icon name="folder" size={11} />
                <b className="ellipsis">{plan.rootName}</b>
                <span className="fold-count">{plan.areas.length} areas</span>
              </div>
              {plan.areas.map((area) => (
                <div key={area.id} className="fold-area">
                  <Icon name="folder" size={11} />
                  <span className="fold-area-name ellipsis">{area.name}</span>
                  <span className="fold-area-meta tnum">{number(area.folders)} folders</span>
                  {area.leaves.slice(0, 5).map((leaf) => (
                    <span key={leaf.name} className="fold-leaf" title={`${leaf.rel}\n${leaf.members.join(", ")}`}>
                      {leaf.name}
                      <b>{leaf.members.length}</b>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="foldcard-body">
          <p className="fold-promise">
            {plan.houseExists
              ? `${plan.before} folder${plan.before === 1 ? "" : "s"} appeared at the top since the house was built. One click puts them back in — the folders keep their names.`
              : "Every folder at the top of this location goes into one tree, so the list you open is short and the rest is one click away. The folders keep their names — nothing is dissolved."}
          </p>

          <div className="fold-nums">
            <span className="fold-num">
              <b className="tnum">{number(plan.before)}</b>
              <em>folders here today</em>
            </span>
            <Icon name="arrowRight" size={13} />
            <span className="fold-num">
              <b className="tnum">{number(plan.after)}</b>
              <em>{plan.after === 1 ? `one folder — ${plan.rootName}/` : "after the fold"}</em>
            </span>
            <span className="fold-pills">
              <span className="fold-pill">{plan.areas.length} areas</span>
              {leaves > 0 ? <span className="fold-pill">{number(leaves)} subfolders</span> : null}
            </span>
          </div>

          <div className="fold-tree">
            <div className="fold-trunk">
              <Icon name="folder" size={11} />
              <b className="ellipsis">{plan.rootName}</b>
              <span className="fold-count tnum">
                {number(plan.folders)} folders · {size(plan.bytes)}
              </span>
            </div>
            {plan.areas.map((area) => (
              <div key={area.id} className="fold-area">
                <Icon name="folder" size={11} />
                <span className="fold-area-name ellipsis">{area.name}</span>
                <span className="fold-area-meta tnum">{number(area.folders)}</span>
                {area.leaves.slice(0, 5).map((leaf) => (
                  <span
                    key={leaf.name}
                    className="fold-leaf"
                    title={`${leaf.rel}\n${leaf.members.slice(0, 12).join(", ")}${leaf.members.length > 12 ? " …" : ""}`}
                  >
                    {leaf.name}
                    <b>{leaf.members.length}</b>
                  </span>
                ))}
                {area.leaves.length > 5 ? <span className="fold-leaf more">+{area.leaves.length - 5}</span> : null}
              </div>
            ))}
          </div>

          <div className="fold-cta">
            <button className="btn primary" disabled={busy} onClick={onFold}>
              <Icon name="layers" size={13} />
              {busy
                ? "Folding…"
                : dryRun
                  ? `Preview: ${number(plan.before)} folders → ${plan.rootName}/`
                  : `Fold ${number(plan.before)} folders into ${plan.rootName}/`}
            </button>
          </div>

          <div className="fold-foot">
            <span className="hint">
              {plan.areas.length} areas · {number(leaves)} subfolders
              {stays > 0 ? ` · ${stays} stay put` : ""} · Ctrl+Z moves everything back
            </span>
            {stays > 0 ? (
              <span className="hint ellipsis" title={plan.stays.map((stay) => `${stay.rel} — ${stay.reason}`).join("\n")}>
                {plan.stays
                  .slice(0, 3)
                  .map((stay) => stay.rel)
                  .join(", ")}
                {stays > 3 ? ` +${stays - 3}` : ""} keep their place
              </span>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
