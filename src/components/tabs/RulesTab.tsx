/**
 * Rules — the tab that turns "I always sort my downloads by hand" into a sentence.
 *
 * Everything Hazel, File Juggler and File Arbor taught us, kept honest: a rule is
 * readable in one line, it shows the files it would touch *before* it touches them,
 * it can be switched off, and a run is one entry in History with one undo.
 */

import { useMemo, useState } from "react";
import { Icon } from "../Icon";
import { Badge, Empty, SectionTitle, Segmented, Spinner, Toggle } from "../ui";
import {
  AUTO_INTERVALS,
  type AutoMode,
} from "../../lib/organizer/rulesStore";
import {
  FIELD_LABEL,
  KINDS,
  OP_LABEL,
  OPS_BY_FIELD,
  NAME_TOKENS,
  QUICK_RULES,
  TOKENS,
  describeRule,
  quickRule,
  validateRule,
  type AutoRule,
  type RuleCondition,
  type RuleEvaluation,
  type RuleField,
  type RuleMatch,
  type RuleSuggestion,
  type RuleOp,
} from "../../lib/organizer/rules";

const KIND_LABEL: Record<string, string> = {
  image: "Image",
  video: "Video",
  audio: "Audio",
  document: "Document",
  archive: "Archive",
  code: "Code",
  other: "Other",
};

const OP_OPTIONS = (field: RuleField) => OPS_BY_FIELD[field].map((op) => ({ id: op, label: OP_LABEL[op] }));

const stamp = (iso: string | null): string => {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

/** "3 min ago" — enough to know a rule is working, without a date to decode. */
function ago(iso?: string): string {
  if (!iso) return "";
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff) || diff < 0) return "";
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export interface RulesTabProps {
  rules: AutoRule[];
  onChange: (rules: AutoRule[]) => void;
  preview: RuleEvaluation | null;
  previewAt: string | null;
  checking: boolean;
  onCheck: () => void;
  onRun: (matches: RuleMatch[], label: string) => void;
  busy: boolean;
  autoOn: boolean;
  onAutoOn: (on: boolean) => void;
  autoEvery: AutoMode["every"];
  onAutoEvery: (seconds: AutoMode["every"]) => void;
  defaultFolder: string;
  onPickFolder: () => Promise<string | null>;
  /** Rules derived from the user's own hand-moves, offered rather than imposed. */
  suggestions: RuleSuggestion[];
  onAdopt: (suggestion: RuleSuggestion) => void;
}

let draftSeq = 0;

function newRule(folder: string): AutoRule {
  draftSeq += 1;
  return {
    id: `rule-new-${Date.now().toString(36)}-${draftSeq}`,
    name: "",
    enabled: true,
    watch: folder ? [folder] : [],
    subfolders: false,
    match: "all",
    conditions: [{ id: `c-${draftSeq}-1`, field: "ext", op: "is", value: "" }],
    action: { type: "move", folder: "" },
    onConflict: "rename",
    createdAt: new Date().toISOString(),
    filed: 0,
  };
}

export function RulesTab({
  rules,
  onChange,
  preview,
  previewAt,
  checking,
  onCheck,
  onRun,
  busy,
  autoOn,
  onAutoOn,
  autoEvery,
  onAutoEvery,
  defaultFolder,
  onPickFolder,
  suggestions,
  onAdopt,
}: RulesTabProps) {
  const [draft, setDraft] = useState<AutoRule | null>(null);
  const [isNew, setIsNew] = useState(false);

  const counts = useMemo(() => {
    const tally = new Map<string, number>();
    for (const match of preview?.matches ?? []) tally.set(match.rule.id, (tally.get(match.rule.id) ?? 0) + 1);
    return tally;
  }, [preview]);

  const matchesFor = (rule: AutoRule): RuleMatch[] => (preview?.matches ?? []).filter((match) => match.rule.id === rule.id);

  const startNew = () => {
    setDraft(newRule(defaultFolder));
    setIsNew(true);
  };

  const startEdit = (rule: AutoRule) => {
    setDraft({ ...rule, conditions: rule.conditions.map((condition) => ({ ...condition })) });
    setIsNew(false);
  };

  const save = () => {
    if (!draft) return;
    const stored: AutoRule = { ...draft, name: draft.name.trim() || "Untitled rule" };
    onChange(isNew ? [...rules, stored] : rules.map((rule) => (rule.id === stored.id ? stored : rule)));
    setDraft(null);
    setIsNew(false);
  };

  const remove = (rule: AutoRule) => {
    onChange(rules.filter((entry) => entry.id !== rule.id));
    if (draft?.id === rule.id) setDraft(null);
  };

  const toggle = (rule: AutoRule, enabled: boolean) => {
    onChange(rules.map((entry) => (entry.id === rule.id ? { ...entry, enabled } : entry)));
  };

  /** A copy is the fastest way to make the next rule — it starts enabled but unused. */
  const duplicate = (rule: AutoRule) => {
    const index = rules.findIndex((entry) => entry.id === rule.id);
    const copy: AutoRule = {
      ...rule,
      id: `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${rule.name} copy`,
      createdAt: new Date().toISOString(),
      lastRun: undefined,
      filed: 0,
      conditions: rule.conditions.map((condition, position) => ({ ...condition, id: `c-${position}-${Date.now().toString(36)}` })),
    };
    const next = [...rules];
    next.splice(index + 1, 0, copy);
    onChange(next);
  };

  /** One switch for "not right now" that does not lose the rules. */
  const pauseAll = (paused: boolean) => onChange(rules.map((rule) => ({ ...rule, enabled: !paused })));

  /** First match wins, so the order of the list is part of the rule. */
  const move = (rule: AutoRule, by: number) => {
    const from = rules.findIndex((entry) => entry.id === rule.id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= rules.length) return;
    const next = [...rules];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const addQuick = (id: string) => {
    const quick = quickRule(id, defaultFolder);
    onChange([...rules, quick]);
  };

  const problems = draft ? validateRule(draft) : [];
  const draftMatches = draft ? (preview?.matches ?? []).filter((match) => match.rule.id === draft.id) : [];
  const runTotal = preview?.matches.length ?? 0;

  return (
    <section className="tabpane rules-tab" aria-label="Rules">
      <div className="panehead">
        <div>
          <SectionTitle>Rules</SectionTitle>
          <p className="panesub">
            Say once where things belong. Every rule shows the files it would move before it moves them, and a run is one
            entry in History with one undo.
          </p>
        </div>
        <div className="panehead-actions">
          <button type="button" className="btn" onClick={onCheck} disabled={checking || rules.length === 0}>
            {checking ? <Spinner /> : <Icon name="scan" />} Check now
          </button>
          <button type="button" className="btn primary" onClick={startNew}>
            <Icon name="plus" /> New rule
          </button>
        </div>
      </div>

      <div className="autobar">
        <Toggle
          checked={autoOn}
          onChange={onAutoOn}
          label="Auto mode"
          hint="Files as soon as a watched file appears, while ArrangeIt is open."
        />
        <span className="autohint">
          {autoOn
            ? `Filing without asking, ${AUTO_INTERVALS.find((entry) => entry.id === autoEvery)?.label ?? "periodically"} — every run can be undone from History.`
            : "Rules only run when you press Check now, then File. Nothing happens behind your back."}
        </span>
        {rules.some((rule) => rule.enabled) ? (
          <button type="button" className="btn tiny" onClick={() => pauseAll(true)}>
            <Icon name="pause" /> Pause all
          </button>
        ) : rules.length > 0 ? (
          <button type="button" className="btn tiny" onClick={() => pauseAll(false)}>
            <Icon name="play" /> Resume all
          </button>
        ) : null}
        <select
          aria-label="How often auto mode checks"
          value={autoEvery}
          onChange={(event) => onAutoEvery(Number(event.target.value) as AutoMode["every"])}
          disabled={!autoOn}
        >
          {AUTO_INTERVALS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </div>

      {suggestions.length > 0 && !draft ? (
        <section className="rules-suggest" aria-label="Rules from what you have already done">
          <div className="suggest-head">
            <Icon name="sparkles" />
            <strong>From your own filing</strong>
            <span>You have done this by hand more than once. One click makes it automatic.</span>
          </div>
          {suggestions.map((suggestion) => (
            <div className="suggestrow" key={suggestion.id}>
              <span className="suggesttext">
                <strong>{suggestion.count}</strong> file{suggestion.count === 1 ? "" : "s"} you moved into{" "}
                <span className="suggestdest">{suggestion.folder}</span>
                {suggestion.exts.length > 0 ? ` — ${suggestion.exts.join(", ")}` : ""}
              </span>
              <button type="button" className="btn tiny" onClick={() => onAdopt(suggestion)}>
                <Icon name="plus" /> Make it a rule
              </button>
            </div>
          ))}
        </section>
      ) : null}

      {draft ? (
        <RuleEditor
          rule={draft}
          problems={problems}
          matchCount={draftMatches.length}
          onPatch={(patch) => setDraft({ ...draft, ...patch })}
          onCancel={() => setDraft(null)}
          onSave={save}
          onPickFolder={async () => {
            const picked = await onPickFolder();
            if (picked) setDraft({ ...draft, watch: [...draft.watch, picked] });
          }}
        />
      ) : null}

      {rules.length === 0 && !draft ? (
        <Empty
          icon="zap"
          title="No rules yet"
          hint="Start from a preset — it watches this folder and files what lands in it. You can edit every part of it afterwards."
          action={
            <div className="quickgrid">
              {QUICK_RULES.map((quick) => (
                <button key={quick.id} type="button" className="quickrule" onClick={() => addQuick(quick.id)}>
                  <strong>{quick.label}</strong>
                  <span>{quick.blurb}</span>
                  <em>→ {quick.folder}</em>
                </button>
              ))}
            </div>
          }
        />
      ) : null}

      {rules.length > 0 ? (
        <div className="rulelist">
          {rules.map((rule, index) => {
            const count = counts.get(rule.id) ?? 0;
            return (
              <article key={rule.id} className="rulecard" data-on={rule.enabled}>
                <div className="rulecard-head">
                  <span className="ruleorder" aria-hidden="true">
                    {index + 1}
                  </span>
                  <Toggle checked={rule.enabled} onChange={(value) => toggle(rule, value)} label={<strong>{rule.name}</strong>} />
                  {count > 0 ? <Badge tone="accent">{count} matching</Badge> : <Badge>{rule.enabled ? "nothing now" : "off"}</Badge>}
                  <div className="rulecard-actions">
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label={`Move ${rule.name} up`}
                      title="Run this rule earlier"
                      onClick={() => move(rule, -1)}
                      disabled={index === 0}
                    >
                      <Icon name="chevronDown" className="flip" />
                    </button>
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label={`Move ${rule.name} down`}
                      title="Run this rule later"
                      onClick={() => move(rule, 1)}
                      disabled={index === rules.length - 1}
                    >
                      <Icon name="chevronDown" />
                    </button>
                    <button
                      type="button"
                      className="btn tiny"
                      onClick={() => onRun(matchesFor(rule), rule.name)}
                      disabled={count === 0 || busy}
                      aria-label={`File now with ${rule.name}`}
                    >
                      File now
                    </button>
                    <button type="button" className="iconbtn" onClick={() => startEdit(rule)} aria-label={`Edit ${rule.name}`} title="Edit">
                      <Icon name="pencil" />
                    </button>
                    <button type="button" className="iconbtn" onClick={() => duplicate(rule)} aria-label={`Duplicate ${rule.name}`} title="Duplicate">
                      <Icon name="layers" />
                    </button>
                    <button type="button" className="iconbtn" onClick={() => remove(rule)} aria-label={`Delete ${rule.name}`} title="Delete">
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
                <p className="rulesentence">{describeRule(rule)}</p>
                <p className="rulemeta">
                  <Icon name="folder" /> {rule.watch.join(" · ") || "no folder yet"}
                  {rule.subfolders ? " (with subfolders)" : ""}
                  <span className="dot" aria-hidden="true">
                    ·
                  </span>
                  {rule.onConflict === "skip" ? "keeps both by skipping" : "renames when the name is taken"}
                  {rule.filed ? (
                    <>
                      <span className="dot" aria-hidden="true">
                        ·
                      </span>
                      {rule.filed} filed{rule.lastRun ? ` · last ${ago(rule.lastRun)}` : ""}
                    </>
                  ) : null}
                </p>
              </article>
            );
          })}
        </div>
      ) : null}

      {preview ? (
        <section className="rule-preview" aria-label="What the rules would do now">
          <div className="pvhead">
            <strong>Right now</strong>
            <span className="pvcount">
              {runTotal === 0
                ? "nothing matches"
                : `${runTotal} file${runTotal === 1 ? "" : "s"} would move`}
              {preview.unmatched > 0 ? ` · ${preview.unmatched} left alone` : ""}
              {previewAt ? ` · checked ${stamp(previewAt)}` : ""}
            </span>
            <button
              type="button"
              className="btn primary"
              onClick={() => onRun(preview.matches, "Rules")}
              disabled={runTotal === 0 || busy}
            >
              <Icon name="play" /> File {runTotal} file{runTotal === 1 ? "" : "s"}
            </button>
          </div>
          {runTotal > 0 ? (
            <ul className="pvlist">
              {preview.matches.slice(0, 8).map((match) => (
                <li key={match.file.path}>
                  <span className="pvfrom" title={match.file.path}>
                    {match.file.name}
                  </span>
                  <Icon name="arrowRight" />
                  <span className="pvto" title={match.targetPath || "Recycle Bin"}>
                    {match.rule.action.type === "recycle" ? "Recycle Bin" : match.targetPath}
                  </span>
                  <span className="pvrule">{match.rule.name}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {runTotal > 8 ? <p className="pvmore">and {runTotal - 8} more</p> : null}
          {preview.used.length > 1 ? (
            <p className="pvused">Order: {preview.used.map((entry) => `${entry.rule.name} (${entry.count})`).join(" → ")}</p>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */

function RuleEditor({
  rule,
  problems,
  matchCount,
  onPatch,
  onCancel,
  onSave,
  onPickFolder,
}: {
  rule: AutoRule;
  problems: string[];
  matchCount: number;
  onPatch: (patch: Partial<AutoRule>) => void;
  onCancel: () => void;
  onSave: () => void;
  onPickFolder: () => void;
}) {
  const patchCondition = (id: string, patch: Partial<RuleCondition>) =>
    onPatch({ conditions: rule.conditions.map((condition) => (condition.id === id ? { ...condition, ...patch } : condition)) });

  const fillValue = (condition: RuleCondition): string => {
    if (condition.field === "kind") return KIND_LABEL[condition.value] ?? condition.value;
    return condition.value;
  };

  return (
    <section className="rule-editor" aria-label={rule.name ? `Editing ${rule.name}` : "New rule"}>
      <div className="editor-head">
        <input
          className="rule-name"
          aria-label="Rule name"
          placeholder="Name this rule — “Invoices to Finance”"
          value={rule.name}
          onChange={(event) => onPatch({ name: event.target.value })}
        />
        <Toggle checked={rule.enabled} onChange={(enabled) => onPatch({ enabled })} label="On" />
      </div>

      <div className="editor-block">
        <span className="blocklabel">Watch</span>
        <div className="watchchips">
          {rule.watch.map((folder) => (
            <span key={folder} className="watchchip">
              <Icon name="folder" />
              <span title={folder}>{folder.split(/[\\/]/).filter(Boolean).slice(-2).join("\\")}</span>
              <button
                type="button"
                aria-label={`Stop watching ${folder}`}
                onClick={() => onPatch({ watch: rule.watch.filter((entry) => entry !== folder) })}
              >
                <Icon name="close" />
              </button>
            </span>
          ))}
          <button type="button" className="btn tiny" onClick={onPickFolder}>
            <Icon name="plus" /> Add folder
          </button>
        </div>
        <Toggle
          checked={rule.subfolders}
          onChange={(subfolders) => onPatch({ subfolders })}
          label="Include subfolders"
          hint="Also look inside the folders inside the ones you watch."
        />
      </div>

      <div className="editor-block">
        <span className="blocklabel">When a file</span>
        <div className="conditions">
          {rule.conditions.map((condition, index) => (
            <div className="condrow" key={condition.id}>
              {index === 0 ? <span className="condjoin">{rule.match === "any" ? "matches any" : "matches all"}</span> : <span className="condjoin">{rule.match === "any" ? "or" : "and"}</span>}
              <select
                aria-label={`Condition ${index + 1} field`}
                value={condition.field}
                onChange={(event) => {
                  const field = event.target.value as RuleField;
                  const op = OPS_BY_FIELD[field][0];
                  patchCondition(condition.id, { field, op, value: field === "kind" ? "image" : condition.value });
                }}
              >
                {(Object.keys(FIELD_LABEL) as RuleField[]).map((field) => (
                  <option key={field} value={field}>
                    {FIELD_LABEL[field]}
                  </option>
                ))}
              </select>
              <select
                aria-label={`Condition ${index + 1} test`}
                value={condition.op}
                onChange={(event) => patchCondition(condition.id, { op: event.target.value as RuleOp })}
              >
                {OP_OPTIONS(condition.field).map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              {condition.field === "kind" ? (
                <select
                  aria-label={`Condition ${index + 1} value`}
                  value={condition.value}
                  onChange={(event) => patchCondition(condition.id, { value: event.target.value })}
                >
                  {KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {KIND_LABEL[kind]}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  aria-label={`Condition ${index + 1} value`}
                  placeholder={condition.field === "size" ? "10MB" : condition.field === "age" ? "30d" : "pdf, docx"}
                  value={fillValue(condition)}
                  onChange={(event) => patchCondition(condition.id, { value: event.target.value })}
                />
              )}
              <button
                type="button"
                className="iconbtn"
                aria-label={`Remove condition ${index + 1}`}
                onClick={() => onPatch({ conditions: rule.conditions.filter((entry) => entry.id !== condition.id) })}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
        </div>
        <div className="editor-row">
          <button
            type="button"
            className="btn tiny"
            onClick={() =>
              onPatch({
                conditions: [
                  ...rule.conditions,
                  { id: `c-${Date.now().toString(36)}`, field: "ext", op: "is", value: "" },
                ],
              })
            }
          >
            <Icon name="plus" /> Add condition
          </button>
          <Segmented
            value={rule.match}
            onChange={(match) => onPatch({ match })}
            options={[
              { id: "all" as const, label: "all must match" },
              { id: "any" as const, label: "any can match" },
            ]}
            ariaLabel="How conditions combine"
          />
        </div>
      </div>

      <div className="editor-block">
        <span className="blocklabel">Then</span>
        <Segmented
          value={rule.action.type}
          onChange={(type) => onPatch({ action: type === "recycle" ? { type: "recycle" } : { type: "move", folder: "" } })}
          options={[
            { id: "move" as const, label: "Move it to" },
            { id: "recycle" as const, label: "Send it to the Recycle Bin" },
          ]}
          ariaLabel="What the rule does"
        />
        {rule.action.type === "move" ? (
          <div className="editor-row">
            <input
              className="destinput"
              aria-label="Destination folder"
              placeholder="Papers  ·  Photos/{year}/{month}  ·  D:\Archive"
              value={rule.action.folder}
              onChange={(event) => onPatch({ action: { type: "move", folder: event.target.value } })}
            />
            <select
              aria-label="When that name is taken"
              value={rule.onConflict}
              onChange={(event) => onPatch({ onConflict: event.target.value as AutoRule["onConflict"] })}
            >
              <option value="rename">keep both (rename the new file)</option>
              <option value="skip">skip it</option>
            </select>
          </div>
        ) : (
          <p className="editor-note">
            Files go to the Recycle Bin, so Windows can put them back — and ArrangeIt records the run in History.
          </p>
        )}
        {rule.action.type === "move" ? (
          <div className="editor-row">
            <input
              className="destinput"
              aria-label="Rename the file to"
              placeholder="Rename it — {date} {name} (leave empty to keep the name)"
              value={rule.rename ?? ""}
              onChange={(event) => onPatch({ rename: event.target.value })}
            />
          </div>
        ) : null}
        {rule.action.type === "move" && rule.rename?.trim() ? (
          <p className="tokens">
            Names get:{" "}
            {NAME_TOKENS.map((token) => (
              <button
                key={token.token}
                type="button"
                className="token"
                title={`${token.label} — e.g. ${token.example}`}
                onClick={() => onPatch({ rename: `${rule.rename ?? ""}${token.token}` })}
              >
                {token.token}
              </button>
            ))}
          </p>
        ) : null}
        {rule.action.type === "move" ? (
          <p className="tokens">
            Folder gets:{" "}
            {TOKENS.map((token) => (
              <button
                key={token.token}
                type="button"
                className="token"
                title={`${token.label} — e.g. ${token.example}`}
                onClick={() =>
                  onPatch({ action: { type: "move", folder: `${rule.action.type === "move" ? rule.action.folder : ""}${token.token}` } })
                }
              >
                {token.token}
              </button>
            ))}
          </p>
        ) : null}
      </div>

      {problems.length > 0 ? (
        <ul className="problems">
          {problems.map((problem) => (
            <li key={problem}>
              <Icon name="alert" /> {problem}
            </li>
          ))}
        </ul>
      ) : (
        <p className="editor-note">
          {matchCount > 0 ? `${matchCount} file${matchCount === 1 ? "" : "s"} match this rule right now.` : "No files match this rule right now — it will start when one does."}
        </p>
      )}

      <div className="editor-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn primary" onClick={onSave} disabled={problems.length > 0}>
          <Icon name="check" /> Save rule
        </button>
      </div>
    </section>
  );
}
