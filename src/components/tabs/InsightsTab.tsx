import type { Insight, InsightAction, InsightKind } from "../../lib/organizer/types";
import { Icon, type IconName } from "../Icon";
import { Badge, Empty, Spinner, Stat } from "../ui";

const KIND_ICON: Record<InsightKind, IconName> = {
  duplicates: "duplicate",
  screenshots: "image",
  large: "sliders",
  stale: "clock",
  mixed: "layers",
  similar: "sparkles",
  unstyled: "palette",
  installers: "download",
  "empty-folders": "folder",
  scattered: "link",
  naming: "pencil",
  "protection-review": "shield",
  "template-opportunity": "sparkles",
};

const KIND_TONE: Record<InsightKind, string> = {
  duplicates: "#f59e0b",
  screenshots: "#38bdf8",
  large: "#a78bfa",
  stale: "#f2c14e",
  mixed: "#34d399",
  similar: "#5b9dff",
  unstyled: "#ec7b45",
  installers: "#ff7d8c",
  "empty-folders": "#7dd3fc",
  scattered: "#a78bfa",
  naming: "#f2c14e",
  "protection-review": "#4ade80",
  "template-opportunity": "#5b9dff",
};

const SEVERITY_LABEL: Record<string, string> = {
  attention: "needs a look",
  suggestion: "suggestion",
  info: "for information",
};

export function InsightsTab({
  insights,
  stats,
  onRun,
  onShow,
  onAction,
  onDismiss,
  busy,
  planBusy,
  analysing = false,
}: {
  insights: Insight[];
  stats: { files: number; bytes: string; folders: number; reclaimable: string };
  onRun: (insight: Insight) => void;
  /** Selects the files an insight is about, without running anything. */
  onShow: (insight: Insight) => void;
  /** v2.5 — a button from `insight.actions`. Opens a tool, never mutates. */
  onAction?: (insight: Insight, action: InsightAction) => void;
  /** v2.5 — hide this card (until `snoozeUntil`). */
  onDismiss?: (insight: Insight) => void;
  busy: boolean;
  planBusy: string | null;
  /** A newer result is being computed; the cards below are the last known ones. */
  analysing?: boolean;
}) {
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="panel-title">
          <Icon name="sparkles" size={14} />
          Folder intelligence
        </span>
        <span className="panel-sub">· what ArrangeIt found in this folder</span>
        <span className="spacer" />
        {analysing ? (
          <span className="badge accent" role="status" aria-live="polite">
            <Spinner />
            analysing…
          </span>
        ) : null}
        <Badge tone={insights.length > 0 ? "accent" : "ok"}>
          {insights.length > 0 ? `${insights.length} suggestions` : "nothing to fix"}
        </Badge>
      </div>

      <div className="statstrip">
        <Stat value={stats.files} label="FILES" />
        <Stat value={stats.bytes} label="TOTAL SIZE" />
        <Stat value={stats.folders} label="FOLDERS" />
        <Stat value={stats.reclaimable} label="RECLAIMABLE" />
      </div>

      <div className="panel-body">
        {insights.length === 0 ? (
          stats.files === 0 ? (
            <Empty
              icon="scan"
              title="Nothing scanned yet"
              hint="Pick a folder in the header — insights appear the moment the scan finishes."
            />
          ) : (
            <Empty icon="check" title="This folder is already tidy" hint="No duplicates, no stale downloads, no junk drawer. Nice." />
          )
        ) : (
          <div className="insights">
            {insights.map((insight) => (
              <article className="insight fade" key={insight.id}>
                <span className="insight-icon" style={{ color: KIND_TONE[insight.kind], background: `${KIND_TONE[insight.kind]}1f` }}>
                  <Icon name={KIND_ICON[insight.kind] ?? "sparkles"} size={15} />
                </span>
                <div className="insight-body">
                  <div className="insight-title">
                    {insight.title}
                    {insight.severity && insight.severity !== "suggestion" ? (
                      <span className={`insight-sev sev-${insight.severity}`}>{SEVERITY_LABEL[insight.severity]}</span>
                    ) : null}
                  </div>
                  <div className="hint">{insight.detail}</div>
                  {insight.impact ? (
                    <span className="impact">
                      <Icon name="zap" size={10} strokeWidth={2.4} />
                      {insight.impact}
                    </span>
                  ) : null}
                  <div className="row wrap" style={{ marginTop: 3, gap: 6 }}>
                    {insight.actions && insight.actions.length > 0 ? (
                      insight.actions.map((action, index) => (
                        <button
                          key={`${action.label}-${index}`}
                          className={`btn sm${action.primary || index === 0 ? "" : " ghost"}`}
                          onClick={() => (onAction ? onAction(insight, action) : onRun(insight))}
                          disabled={busy || planBusy === insight.id}
                          title="Opens this tool with a plan you review before anything moves"
                        >
                          {planBusy === insight.id && index === 0 ? <Spinner /> : null}
                          {action.label}
                        </button>
                      ))
                    ) : (
                      <button className="btn sm" onClick={() => onRun(insight)} disabled={busy || planBusy === insight.id}>
                        {planBusy === insight.id ? <Spinner /> : null}
                        {insight.actionLabel}
                      </button>
                    )}
                    {insight.files && insight.files.length > 0 && !insight.actions?.some((action) => action.tool === "files") ? (
                      <button className="btn sm ghost" onClick={() => onShow(insight)} title="Select these files in the list on the left">
                        <Icon name="search" size={11} />
                        Show {insight.count ?? insight.files.length} file{(insight.count ?? insight.files.length) === 1 ? "" : "s"}
                      </button>
                    ) : null}
                    {insight.dismissible && onDismiss ? (
                      <button
                        className="btn sm ghost insight-snooze"
                        onClick={() => onDismiss(insight)}
                        title="Hide this suggestion for a while"
                      >
                        <Icon name="close" size={11} />
                        Not now
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <div className="footbar">
        <Icon name="info" size={12} style={{ color: "var(--text-3)" }} />
        <span className="hint">
          Suggestions are computed locally from names, sizes and dates — one click turns any of them into an arrange plan you
          review before anything moves.
        </span>
      </div>
    </div>
  );
}
