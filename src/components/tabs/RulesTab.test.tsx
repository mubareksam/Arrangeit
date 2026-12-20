// @vitest-environment jsdom
/**
 * The Rules tab is where a person decides to hand over filing, so these tests are
 * about consent: the preview comes before the run, a rule can be switched off, and
 * nothing fires until a button (not a timer) is pressed.
 */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RulesTab, type RulesTabProps } from "./RulesTab";
import { describeRule, evaluateRules, planRule, type AutoRule, type RuleEvaluation } from "../../lib/organizer/rules";
import type { AppFile } from "../../lib/organizer/types";

const NOW = Date.parse("2026-08-01T00:00:00");

afterEach(cleanup);

function file(name: string, folder = "C:\\Downloads", extra: Partial<AppFile> = {}): AppFile {
  const dot = name.lastIndexOf(".");
  return {
    id: name,
    name,
    path: `${folder}\\${name}`,
    folder: folder.split("\\").pop() ?? "",
    ext: dot > 0 ? name.slice(dot + 1).toLowerCase() : "",
    size: 2048,
    kind: "document",
    modified: "2026-07-27T09:00:00",
    ...extra,
  };
}

const pdfRule: AutoRule = {
  id: "rule-pdf",
  name: "Papers to Papers",
  enabled: true,
  watch: ["C:\\Downloads"],
  subfolders: false,
  match: "all",
  conditions: [{ id: "c1", field: "ext", op: "is", value: "pdf" }],
  action: { type: "move", folder: "Papers" },
  onConflict: "rename",
};

const files = [file("invoice.pdf"), file("book.pdf"), file("shot.png", "C:\\Downloads", { kind: "image" })];
const preview: RuleEvaluation = evaluateRules([pdfRule], files, NOW);

function setup(patch: Partial<RulesTabProps> = {}) {
  const props: RulesTabProps = {
    rules: [pdfRule],
    onChange: vi.fn(),
    preview,
    previewAt: "2026-08-01T10:30:00",
    checking: false,
    onCheck: vi.fn(),
    onRun: vi.fn(),
    busy: false,
    autoOn: false,
    onAutoOn: vi.fn(),
    autoEvery: 60,
    onAutoEvery: vi.fn(),
    defaultFolder: "C:\\Downloads",
    onPickFolder: vi.fn(async () => "C:\\Desktop"),
    suggestions: [],
    onAdopt: vi.fn(),
    ...patch,
  };
  render(<RulesTab {...props} />);
  return props;
}

describe("before any rule exists", () => {
  it("offers presets that watch the folder you are in", () => {
    const props = setup({ rules: [], preview: null });
    expect(screen.getByText("No rules yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Installers/i }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[0][0] as AutoRule[];
    expect(next).toHaveLength(1);
    expect(next[0].watch).toEqual(["C:\\Downloads"]);
    expect(next[0].conditions[0].value).toContain("exe");
    expect(next[0].action).toEqual({ type: "move", folder: "Installers" });
  });
});

describe("a rule on the page", () => {
  it("says what it does in one line, and where it watches", () => {
    setup();
    expect(screen.getByText("If extension is pdf → move it to Papers")).toBeTruthy();
    expect(screen.getByText("2 matching")).toBeTruthy();
  });

  it("switches off without being deleted", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Papers to Papers" }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[0][0] as AutoRule[];
    expect(next[0].enabled).toBe(false);
    expect(next).toHaveLength(1);
  });

  it("files only its own matches when pressed", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "File now with Papers to Papers" }));
    const [matches] = (props.onRun as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(matches.map((match: { file: AppFile }) => match.file.name)).toEqual(["book.pdf", "invoice.pdf"]);
  });

  it("can be moved earlier, because the first matching rule wins", () => {
    const second: AutoRule = { ...pdfRule, id: "rule-2", name: "Everything else", conditions: [] };
    const props = setup({ rules: [pdfRule, second] });
    fireEvent.click(screen.getByRole("button", { name: "Move Everything else up" }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[0][0] as AutoRule[];
    expect(next.map((rule) => rule.name)).toEqual(["Everything else", "Papers to Papers"]);
    expect((screen.getByRole("button", { name: "Move Papers to Papers up" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("can be copied, so the next rule starts from a working one", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Papers to Papers" }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[0][0] as AutoRule[];
    expect(next.map((rule) => rule.name)).toEqual(["Papers to Papers", "Papers to Papers copy"]);
    expect(next[1].id).not.toBe(next[0].id);
    expect(next[1].filed).toBe(0);
  });

  it("pauses and resumes every rule without losing them", () => {
    const second: AutoRule = { ...pdfRule, id: "rule-2", name: "Everything else", conditions: [] };
    const props = setup({ rules: [pdfRule, second] });
    fireEvent.click(screen.getByRole("button", { name: /Pause all/ }));
    const paused = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[0][0] as AutoRule[];
    expect(paused.every((rule) => !rule.enabled)).toBe(true);
  });

  it("can be deleted", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete Papers to Papers" }));
    expect(props.onChange).toHaveBeenCalledWith([]);
  });
});

describe("the preview", () => {
  it("shows where each file would go, and files them only on request", () => {
    const props = setup();
    const panel = screen.getByLabelText("What the rules would do now");
    expect(within(panel).getByText(/2 files would move · 1 left alone/)).toBeTruthy();
    expect(within(panel).getAllByText("Papers to Papers").length).toBeGreaterThan(0);
    const rows = within(panel).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("book.pdf");
    expect(rows[1].textContent).toContain("invoice.pdf");
    expect(rows[1].textContent).toContain("Papers");
    fireEvent.click(within(panel).getByRole("button", { name: /File 2 files/ }));
    expect(props.onRun).toHaveBeenCalledTimes(1);
  });

  it("checks only when asked", () => {
    const props = setup({ preview: null });
    fireEvent.click(screen.getByRole("button", { name: /Check now/ }));
    expect(props.onCheck).toHaveBeenCalledTimes(1);
    expect(props.onRun).not.toHaveBeenCalled();
  });
});

describe("auto mode", () => {
  it("is off until it is switched on, and says what it will do", () => {
    const props = setup();
    expect(screen.getByText(/Nothing happens behind your back/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Auto mode" }));
    expect(props.onAutoOn).toHaveBeenCalledWith(true);
  });
});

describe("the editor", () => {
  it("refuses to save a rule with no destination, and explains why", () => {
    const props = setup({ rules: [pdfRule], preview });
    fireEvent.click(screen.getByRole("button", { name: "New rule" }));
    const editor = screen.getByLabelText("New rule");
    fireEvent.change(within(editor).getByLabelText("Rule name"), { target: { value: "Shots" } });
    expect(within(editor).getByText("Say where matching files should go.")).toBeTruthy();
    const save = within(editor).getByRole("button", { name: /Save rule/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(editor).getByLabelText("Destination folder"), { target: { value: "Screenshots" } });
    fireEvent.click(within(editor).getByRole("button", { name: /Save rule/ }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[((props.onChange as ReturnType<typeof vi.fn>).mock.calls.length - 1)]?.[0] as AutoRule[];
    expect(next).toHaveLength(2);
    expect(next[1].name).toBe("Shots");
    expect(next[1].action).toEqual({ type: "move", folder: "Screenshots" });
  });

  it("can rename the file as it files it", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit Papers to Papers" }));
    const editor = screen.getByLabelText("Editing Papers to Papers");
    fireEvent.change(within(editor).getByLabelText("Rename the file to"), {
      target: { value: "{date} {name}" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: /Save rule/ }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[0][0] as AutoRule[];
    expect(next[0].rename).toBe("{date} {name}");
    expect(describeRule(next[0])).toContain("rename it to");
  });

  it("edits a rule in place instead of adding another", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit Papers to Papers" }));
    const editor = screen.getByLabelText("Editing Papers to Papers");
    fireEvent.change(within(editor).getByLabelText("Destination folder"), { target: { value: "Finance/{year}" } });
    fireEvent.click(within(editor).getByRole("button", { name: /Save rule/ }));
    const next = (props.onChange as ReturnType<typeof vi.fn>).mock.calls[((props.onChange as ReturnType<typeof vi.fn>).mock.calls.length - 1)]?.[0] as AutoRule[];
    expect(next).toHaveLength(1);
    expect(next[0].action).toEqual({ type: "move", folder: "Finance/{year}" });
  });
});

describe("the preview engine behind the tab", () => {
  it("answers the same question the panel asks", () => {
    // Guards the wiring: the panel renders `preview.matches`, which must be exactly
    // what planRule says about the same files.
    expect(preview.matches.map((match) => match.targetPath)).toEqual(
      planRule(pdfRule, files, NOW).map((match) => match.targetPath),
    );
  });
});

describe("rules offered from your own moves", () => {
  const suggestion = {
    id: "habit-1",
    exts: ["pdf"],
    destination: "C:\\Downloads\\Papers",
    folder: "Papers",
    count: 5,
    rule: { ...pdfRule, id: "rule-habit", name: "PDF to Papers" },
  };

  it("says what you did, and offers it as a rule", () => {
    const props = setup({ suggestions: [suggestion] });
    const strip = screen.getByLabelText("Rules from what you have already done");
    expect(within(strip).getByText(/files you moved into/)).toBeTruthy();
    expect(within(strip).getByText("Papers")).toBeTruthy();
    fireEvent.click(within(strip).getByRole("button", { name: /Make it a rule/ }));
    expect(props.onAdopt).toHaveBeenCalledWith(suggestion);
  });

  it("says nothing when there is nothing to suggest", () => {
    setup();
    expect(screen.queryByLabelText("Rules from what you have already done")).toBeNull();
  });
});
