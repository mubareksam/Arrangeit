/**
 * Rules are the part of the app that acts without being watched, so the tests are
 * written as the questions a person asks before trusting one: does it catch the
 * right files, does the first rule win, where does the file actually land, and
 * what happens when the destination already has that name.
 */

import { describe, expect, it } from "vitest";
import {
  describeRule,
  evaluateRules,
  expandName,
  expandTokens,
  groupRuleMatches,
  inScope,
  matchesRule,
  parseAge,
  parseSize,
  planRule,
  planRuleFile,
  quickRule,
  rulesFromHistory,
  sanitiseRules,
  uniquifyNames,
  validateRule,
  type AutoRule,
} from "./rules";
import type { AppFile, UndoRecord } from "./types";

let counter = 0;

function file(path: string, extra: Partial<AppFile> = {}): AppFile {
  counter += 1;
  const name = path.slice(path.lastIndexOf("\\") + 1);
  const dot = name.lastIndexOf(".");
  return {
    id: `r${counter}`,
    name,
    path,
    folder: path.slice(0, path.lastIndexOf("\\")).split("\\").pop() ?? "",
    ext: dot > 0 ? name.slice(dot + 1).toLowerCase() : "",
    size: 1024,
    kind: "document",
    modified: "2026-07-27T10:00:00",
    ...extra,
  };
}

const NOW = Date.parse("2026-08-01T00:00:00");

function rule(partial: Partial<AutoRule> = {}): AutoRule {
  return {
    id: "rule-1",
    name: "PDFs to Papers",
    enabled: true,
    watch: ["C:\\Downloads"],
    subfolders: false,
    match: "all",
    conditions: [{ id: "c1", field: "ext", op: "is", value: "pdf" }],
    action: { type: "move", folder: "Papers" },
    onConflict: "rename",
    ...partial,
  };
}

describe("parsing what a person typed", () => {
  it("reads sizes", () => {
    expect(parseSize("10MB")).toBe(10 * 1024 ** 2);
    expect(parseSize("2 gb")).toBe(2 * 1024 ** 3);
    expect(parseSize("900k")).toBe(900 * 1024);
    expect(parseSize("1048576")).toBe(1048576);
  });

  it("reads ages, with days as the default", () => {
    expect(parseAge("30d")).toBe(30 * 86_400_000);
    expect(parseAge("2w")).toBe(14 * 86_400_000);
    expect(parseAge("12h")).toBe(12 * 3_600_000);
    expect(parseAge("45")).toBe(45 * 86_400_000);
  });
});

describe("conditions", () => {
  it("matches a list of extensions, with or without dots", () => {
    const rule = { conditions: [{ id: "c", field: "ext" as const, op: "is" as const, value: ".pdf, DOCX" }] };
    expect(matchesRule(file("C:\\a\\x.pdf"), rule as AutoRule, NOW)).toBe(true);
    expect(matchesRule(file("C:\\a\\x.docx"), rule as AutoRule, NOW)).toBe(true);
    expect(matchesRule(file("C:\\a\\x.png"), rule as AutoRule, NOW)).toBe(false);
  });

  it("matches names with contains, starts with and a regex", () => {
    const f = file("C:\\a\\Invoice-2026-07.pdf");
    expect(matchesRule(f, rule({ conditions: [{ id: "c", field: "name", op: "contains", value: "invoice" }] }), NOW)).toBe(true);
    expect(matchesRule(f, rule({ conditions: [{ id: "c", field: "name", op: "startsWith", value: "Invoice" }] }), NOW)).toBe(true);
    expect(matchesRule(f, rule({ conditions: [{ id: "c", field: "name", op: "matches", value: "^invoice-\\d{4}-\\d{2}\\.pdf$" }] }), NOW)).toBe(true);
  });

  it("survives a broken regex instead of throwing", () => {
    const bad = rule({ conditions: [{ id: "c", field: "name", op: "matches", value: "([unclosed" }] });
    expect(matchesRule(file("C:\\a\\x.pdf"), bad, NOW)).toBe(false);
    expect(validateRule(bad).some((problem) => /not a valid pattern/.test(problem))).toBe(true);
  });

  it("compares size and age against the clock it is given", () => {
    const big = file("C:\\a\\x.pdf", { size: 40 * 1024 ** 2 });
    expect(matchesRule(big, rule({ conditions: [{ id: "c", field: "size", op: "greaterThan", value: "10MB" }] }), NOW)).toBe(true);
    const old = file("C:\\a\\x.pdf", { modified: "2026-06-01T00:00:00" });
    expect(matchesRule(old, rule({ conditions: [{ id: "c", field: "age", op: "olderThan", value: "30d" }] }), NOW)).toBe(true);
    expect(matchesRule(old, rule({ conditions: [{ id: "c", field: "age", op: "olderThan", value: "90d" }] }), NOW)).toBe(false);
  });

  it("combines conditions with all and any", () => {
    const pdf = file("C:\\a\\invoice.pdf");
    const both = rule({
      conditions: [
        { id: "c1", field: "ext", op: "is", value: "pdf" },
        { id: "c2", field: "name", op: "contains", value: "statement" },
      ],
    });
    expect(matchesRule(pdf, both, NOW)).toBe(false);
    expect(matchesRule(pdf, { ...both, match: "any" }, NOW)).toBe(true);
  });

  it("treats an empty rule as 'everything here'", () => {
    expect(matchesRule(file("C:\\a\\x.png"), rule({ conditions: [] }), NOW)).toBe(true);
  });
});

describe("where the file lands", () => {
  it("uses the watched folder as the base for a relative destination", () => {
    const match = planRuleFile(rule(), file("C:\\Downloads\\invoice.pdf"), NOW);
    expect(match?.destination).toBe("C:\\Downloads\\Papers");
  });

  it("uses an absolute destination as written", () => {
    const match = planRuleFile(rule({ action: { type: "move", folder: "D:\\Archive\\Papers" } }), file("C:\\Downloads\\a.pdf"), NOW);
    expect(match?.destination).toBe("D:\\Archive\\Papers");
  });

  it("fills in dates, kinds and the folder it came from", () => {
    const photo = file("C:\\Shoots\\img.jpg", { kind: "image", modified: "2026-03-09T12:00:00" });
    expect(expandTokens("Photos/{year}/{month}", photo, NOW)).toBe("Photos/2026/03");
    expect(expandTokens("{kind}/{date}", photo, NOW)).toBe("Images/2026-03-09");
    expect(expandTokens("{parent}/{ext}", photo, NOW)).toBe("Shoots/JPG");
  });

  it("hangs a rule's relative destination from the watched folder, not the file's", () => {
    const deep = file("C:\\Downloads\\2026\\invoice.pdf");
    const match = planRuleFile(rule(), deep, NOW);
    expect(match?.destination).toBe("C:\\Downloads\\Papers");
  });
});

describe("the rule book", () => {
  it("lets the first matching rule win", () => {
    const first = rule({ id: "a", name: "Invoices", conditions: [{ id: "c", field: "name", op: "contains", value: "invoice" }], action: { type: "move", folder: "Finance" } });
    const second = rule({ id: "b", name: "All PDFs" });
    const evaluation = evaluateRules([first, second], [file("C:\\Downloads\\invoice.pdf"), file("C:\\Downloads\\book.pdf")], NOW);
    expect(evaluation.matches.map((match) => [match.file.name, match.rule.name])).toEqual([
      ["book.pdf", "All PDFs"],
      ["invoice.pdf", "Invoices"],
    ]);
    expect(evaluation.unmatched).toBe(0);
  });

  it("ignores disabled rules and counts what nothing claimed", () => {
    const evaluation = evaluateRules(
      [rule({ enabled: false })],
      [file("C:\\Downloads\\a.pdf"), file("C:\\Downloads\\b.png")],
      NOW,
    );
    expect(evaluation.matches).toHaveLength(0);
    expect(evaluation.unmatched).toBe(2);
  });

  it("never plans a file onto itself", () => {
    const inside = file("C:\\Downloads\\Papers\\a.pdf");
    const evaluation = evaluateRules([rule()], [inside], NOW);
    expect(evaluation.matches).toHaveLength(0);
  });

  it("can send a file to the Recycle Bin instead of filing it", () => {
    const bins = rule({ action: { type: "recycle" }, conditions: [{ id: "c", field: "ext", op: "is", value: "tmp" }] });
    const match = planRule(bins, [file("C:\\Downloads\\x.tmp")], NOW)[0];
    expect(match.rule.action.type).toBe("recycle");
    expect(match.targetPath).toBe("");
  });

  it("reports which rules were used and how often", () => {
    const evaluation = evaluateRules([rule()], [file("C:\\Downloads\\a.pdf"), file("C:\\Downloads\\b.pdf")], NOW);
    expect(evaluation.used).toHaveLength(1);
    expect(evaluation.used[0].count).toBe(2);
  });
});

describe("rules a person can read and trust", () => {
  it("describes itself in one line", () => {
    expect(describeRule(rule())).toBe("If extension is pdf → move it to Papers");
    expect(describeRule(rule({ action: { type: "recycle" } }))).toContain("Recycle Bin");
  });

  it("explains what is missing before it can be saved", () => {
    expect(validateRule(rule({ watch: [], name: " " }))).toEqual(
      expect.arrayContaining(["Give the rule a name.", "Pick at least one folder to watch."]),
    );
    expect(validateRule(rule({ action: { type: "move", folder: "" } }))).toContain("Say where matching files should go.");
  });

  it("builds a working quick rule for each preset", () => {
    for (const id of ["images", "documents", "videos", "audio", "archives", "installers", "code"]) {
      const quick = quickRule(id, "C:\\Downloads");
      expect(quick.watch).toEqual(["C:\\Downloads"]);
      expect(quick.conditions[0].value.split(",").length).toBeGreaterThan(3);
      expect(validateRule(quick)).toEqual([]);
    }
  });

  it("drops malformed stored rules instead of trusting them", () => {
    const stored = sanitiseRules([
      { id: "ok", name: "Fine", watch: "not-an-array", conditions: [{ field: "ext", op: "is", value: "pdf" }], action: { type: "move", folder: "X" } },
      { nope: true },
      null,
    ]);
    expect(stored).toHaveLength(1);
    expect(stored[0].watch).toEqual([]);
    expect(stored[0].conditions).toHaveLength(1);
    expect(stored[0].onConflict).toBe("rename");
  });
});

describe("a rule only touches what it watches", () => {
  it("claims files directly in a watched folder", () => {
    expect(inScope(rule(), file("C:\\Downloads\\a.pdf"))).toBe(true);
  });

  it("leaves subfolders alone unless the rule says otherwise", () => {
    const deep = file("C:\\Downloads\\2026\\a.pdf");
    expect(inScope(rule(), deep)).toBe(false);
    expect(inScope(rule({ subfolders: true }), deep)).toBe(true);
  });

  it("ignores folders it does not watch", () => {
    expect(inScope(rule(), file("C:\\Documents\\a.pdf"))).toBe(false);
  });
});

describe("matches become one callable job", () => {
  it("groups a relative destination under the watched folder", () => {
    const batch = groupRuleMatches(planRule(rule(), [file("C:\\Downloads\\a.pdf"), file("C:\\Downloads\\b.pdf")], NOW));
    expect(batch.jobs).toHaveLength(1);
    expect(batch.jobs[0].root).toBe("C:\\Downloads");
    expect(batch.jobs[0].targetFolder).toBe("Papers");
    expect(batch.jobs[0].items.map((item) => item.targetPath)).toEqual([
      "C:\\Downloads\\Papers\\a.pdf",
      "C:\\Downloads\\Papers\\b.pdf",
    ]);
  });

  it("climbs to the shared folder for an absolute destination", () => {
    const absolute = rule({ action: { type: "move", folder: "C:\\Users\\Sam\\Documents\\Papers" } });
    const batch = groupRuleMatches(planRule(absolute, [file("C:\\Downloads\\a.pdf")], NOW));
    expect(batch.jobs[0].root).toBe("C:\\");
    expect(batch.jobs[0].targetFolder).toBe("Users\\Sam\\Documents\\Papers");
  });

  it("keeps rules with different conflict policies apart", () => {
    const keep = rule({ id: "a", onConflict: "skip" });
    const rename = rule({ id: "b", onConflict: "rename", conditions: [{ id: "c", field: "ext", op: "is", value: "pdf" }] });
    const matches = planRule(keep, [file("C:\\Downloads\\a.pdf")], NOW);
    const batch = groupRuleMatches([...matches, ...planRule(rename, [file("C:\\Downloads\\b.pdf")], NOW)]);
    expect(batch.jobs).toHaveLength(2);
  });

  it("separates Recycle Bin matches from moves", () => {
    const bins = rule({ action: { type: "recycle" }, conditions: [{ id: "c", field: "ext", op: "is", value: "pdf" }] });
    const batch = groupRuleMatches(planRule(bins, [file("C:\\Downloads\\a.pdf")], NOW));
    expect(batch.jobs).toHaveLength(0);
    expect(batch.recycled).toHaveLength(1);
  });

  it("refuses a destination on another drive with a reason a person can read", () => {
    const elsewhere = rule({ action: { type: "move", folder: "D:\\Archive" } });
    const batch = groupRuleMatches(planRule(elsewhere, [file("C:\\Downloads\\a.pdf")], NOW));
    expect(batch.jobs).toHaveLength(0);
    expect(batch.refused[0].reason).toMatch(/another drive/);
  });
});

describe("renaming while filing", () => {
  const scan = file("C:\\Downloads\\scan.pdf", { modified: "2026-07-27T09:15:00" });

  it("fills names from the file itself and keeps the extension", () => {
    expect(expandName("{date} {name}", scan, NOW)).toBe("2026-07-27 scan.pdf");
    expect(expandName("{year}-{month}-{day} {kind}", scan, NOW)).toBe("2026-07-27 Document.pdf");
    expect(expandName("scan-{counter}", scan, NOW, 4)).toBe("scan-4.pdf");
  });

  it("removes what Windows will not allow in a name", () => {
    expect(expandName('a:b*c?"d"<e>|f', scan, NOW)).toBe("a b c d e f.pdf");
    expect(expandName("   ", scan, NOW)).toBe("scan.pdf");
  });

  it("puts the new name in the planned destination", () => {
    const renameRule = rule({ rename: "{date} {name}" });
    const match = planRuleFile(renameRule, scan, NOW);
    expect(match?.nextName).toBe("2026-07-27 scan.pdf");
    expect(match?.targetPath).toBe("C:\\Downloads\\Papers\\2026-07-27 scan.pdf");
  });

  it("numbers files that would otherwise collide", () => {
    expect(uniquifyNames(["a.pdf", "a.pdf", "b.pdf", "A.PDF (2)"])).toEqual([
      "a.pdf",
      "a (2).pdf",
      "b.pdf",
      "A.PDF (2)",
    ]);
  });

  it("keeps renamed matches in their own job", () => {
    const renameRule = rule({ rename: "{name}" });
    const plain = { ...rule(), id: "plain" };
    const matches = [
      ...planRule(renameRule, [file("C:\\Downloads\\a.pdf")], NOW),
      ...planRule(plain, [file("C:\\Downloads\\b.pdf")], NOW),
    ];
    const batch = groupRuleMatches(matches);
    expect(batch.jobs).toHaveLength(2);
    expect(batch.jobs.flatMap((job) => [...job.renames.values()])).toEqual(["a.pdf"]);
  });

  it("says so in the rule's sentence", () => {
    expect(describeRule(rule({ rename: "{date} {name}" }))).toContain("rename it to “{date} {name}”");
  });
});

describe("a rule must not file its own output", () => {
  it("leaves files already in the destination alone", () => {
    const already = file("C:\\Downloads\\Papers\\book.pdf");
    expect(planRule(rule(), [already], NOW)).toHaveLength(0);
  });

  it("does not rename a file over and over, even with {name} in the pattern", () => {
    const renameRule = rule({ rename: "inv-{name}" });
    const inside = file("C:\\Downloads\\Papers\\inv-book.pdf");
    expect(planRule(renameRule, [inside], NOW)).toHaveLength(0);
  });
});

describe("rules learned from what you have already done", () => {
  const ROOT = "C:\\Users\\Sam\\Desktop";
  const act = (from: string, to: string, extra: Partial<UndoRecord> = {}): UndoRecord => ({
    id: `u-${from}-${to}`,
    at: "2026-07-30T10:00:00",
    kind: "arrange",
    label: "Moved",
    entries: [],
    ops: [{ from, to }],
    ...extra,
  });

  it("turns three hand-moves into one rule for that folder", () => {
    const actions = [
      act(`${ROOT}\\a.pdf`, `${ROOT}\\Papers\\a.pdf`),
      act(`${ROOT}\\b.pdf`, `${ROOT}\\Papers\\b.pdf`),
      act(`${ROOT}\\c.pdf`, `${ROOT}\\Papers\\c.pdf`),
    ];
    const suggestions = rulesFromHistory(actions, ROOT);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].folder).toBe("Papers");
    expect(suggestions[0].count).toBe(3);
    expect(suggestions[0].rule.watch).toEqual([ROOT]);
    expect(suggestions[0].rule.action).toEqual({ type: "move", folder: "Papers" });
    expect(suggestions[0].rule.conditions[0].value).toBe("pdf");
    expect(validateRule(suggestions[0].rule)).toEqual([]);
  });

  it("waits for a pattern, not a single decision", () => {
    const actions = [
      act(`${ROOT}\\a.pdf`, `${ROOT}\\Papers\\a.pdf`),
      act(`${ROOT}\\b.pdf`, `${ROOT}\\Papers\\b.pdf`),
    ];
    expect(rulesFromHistory(actions, ROOT)).toHaveLength(0);
  });

  it("ignores runs that were undone, and renames inside one folder", () => {
    const undone = [
      act(`${ROOT}\\a.pdf`, `${ROOT}\\Papers\\a.pdf`, { undone: true }),
      act(`${ROOT}\\b.pdf`, `${ROOT}\\Papers\\b.pdf`, { undone: true }),
      act(`${ROOT}\\c.pdf`, `${ROOT}\\Papers\\c.pdf`, { undone: true }),
    ];
    expect(rulesFromHistory(undone, ROOT)).toHaveLength(0);

    const renames = [
      act(`${ROOT}\\a.pdf`, `${ROOT}\\a-2026.pdf`),
      act(`${ROOT}\\b.pdf`, `${ROOT}\\b-2026.pdf`),
      act(`${ROOT}\\c.pdf`, `${ROOT}\\c-2026.pdf`),
    ];
    expect(rulesFromHistory(renames, ROOT)).toHaveLength(0);
  });

  it("does not suggest what a rule already does", () => {
    const actions = [
      act(`${ROOT}\\a.pdf`, `${ROOT}\\Papers\\a.pdf`),
      act(`${ROOT}\\b.pdf`, `${ROOT}\\Papers\\b.pdf`),
      act(`${ROOT}\\c.pdf`, `${ROOT}\\Papers\\c.pdf`),
    ];
    expect(rulesFromHistory(actions, ROOT, [rule({ action: { type: "move", folder: "Papers" } })])).toHaveLength(0);
  });

  it("keeps a destination outside the folder as an absolute one", () => {
    const actions = [
      act(`${ROOT}\\a.pdf`, "D:\\Archive\\a.pdf"),
      act(`${ROOT}\\b.pdf`, "D:\\Archive\\b.pdf"),
      act(`${ROOT}\\c.pdf`, "D:\\Archive\\c.pdf"),
    ];
    const [suggestion] = rulesFromHistory(actions, ROOT);
    expect(suggestion.folder).toBe("D:\\Archive");
    expect(suggestion.rule.action).toEqual({ type: "move", folder: "D:\\Archive" });
  });

  it("merges the extensions that keep going to the same place, and caps the list", () => {
    const actions = [
      act(`${ROOT}\\a.pdf`, `${ROOT}\\Papers\\a.pdf`),
      act(`${ROOT}\\b.docx`, `${ROOT}\\Papers\\b.docx`),
      act(`${ROOT}\\c.pdf`, `${ROOT}\\Papers\\c.pdf`),
      ...["d", "e", "f", "g"].map((name) => act(`${ROOT}\\${name}.pdf`, `${ROOT}\\Elsewhere\\${name}.pdf`)),
      ...["h", "i", "j"].map((name) => act(`${ROOT}\\${name}.png`, `${ROOT}\\Pics\\${name}.png`)),
    ];
    const suggestions = rulesFromHistory(actions, ROOT);
    expect(suggestions.length).toBeLessThanOrEqual(3);
    const papers = suggestions.find((entry) => entry.folder === "Papers");
    expect(papers?.exts).toEqual(["docx", "pdf"]);
    expect(papers?.rule.conditions[0].value).toBe("docx, pdf");
    // The busiest destination comes first.
    expect(suggestions[0].folder).toBe("Elsewhere");
  });
});
