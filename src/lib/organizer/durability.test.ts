// @vitest-environment jsdom
/**
 * Storage is the one place in ArrangeIt that can hold a half-written record from
 * a crash or something a user typed into the devtools console. Every test here is
 * about not trusting it — and about never offering an undo that cannot work.
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  HISTORY_LIMIT,
  beginJournal,
  closeJournal,
  forgetRecentFolder,
  isExcluded,
  noteRecentFolder,
  readExcludedFolders,
  readHistory,
  readJournal,
  readRecentFolders,
  verifyHistory,
  writeExcludedFolders,
  writeHistory,
} from "./durability";
import type { UndoRecord } from "./types";

const action = (id: string, extra: Partial<UndoRecord> = {}): UndoRecord => ({
  id,
  kind: "arrange",
  label: `Action ${id}`,
  entries: [],
  ops: [{ from: `C:\\Root\\a-${id}.jpg`, to: `C:\\Root\\Photos\\a-${id}.jpg` }],
  at: "2026-01-01T10:00:00",
  ...extra,
});

beforeEach(() => {
  localStorage.clear();
});

describe("history", () => {
  it("round-trips actions", () => {
    writeHistory([action("1"), action("2")]);
    expect(readHistory().map((record) => record.id)).toEqual(["1", "2"]);
  });

  it("keeps the newest actions and drops the oldest", () => {
    const many = Array.from({ length: HISTORY_LIMIT + 20 }, (_, index) => action(String(index)));
    writeHistory(many);
    const stored = readHistory();
    expect(stored).toHaveLength(HISTORY_LIMIT);
    expect(stored[stored.length - 1].id).toBe(String(HISTORY_LIMIT + 19));
  });

  it("survives rubbish in storage", () => {
    localStorage.setItem("arrangeit.history.v1", "{not json");
    expect(readHistory()).toEqual([]);
    localStorage.setItem("arrangeit.history.v1", JSON.stringify([{ nope: true }, 42, action("good")]));
    expect(readHistory().map((record) => record.id)).toEqual(["good"]);
  });

  it("keeps the undone flag across a restart", () => {
    writeHistory([action("1", { undone: true })]);
    expect(readHistory()[0].undone).toBe(true);
  });
});

describe("verifyHistory", () => {
  it("offers an action whose files are still where it left them", () => {
    const [record] = verifyHistory([action("1")], () => true);
    expect(record.reversible).not.toBe(false);
    expect(record.note).toBeUndefined();
  });

  it("explains an action whose files have moved", () => {
    const [record] = verifyHistory([action("1")], () => false);
    expect(record.reversible).toBe(false);
    expect(record.note).toContain("moved since");
  });

  it("does not re-check actions that were already undone", () => {
    const [record] = verifyHistory([action("1", { undone: true })], () => false);
    expect(record.note).toBeUndefined();
  });

  it("offers an action again when the missing files come back", () => {
    const blocked = { ...action("1"), reversible: false, note: "These files have moved since — gone" };
    const [record] = verifyHistory([blocked], () => true);
    expect(record.reversible).toBeUndefined();
  });
});

describe("journal", () => {
  it("is empty until a run starts", () => {
    expect(readJournal()).toBeNull();
  });

  it("is written before the run and closed after it", () => {
    beginJournal({ id: "run-1", kind: "arrange", label: "Moving 12 files", paths: ["C:\\Root\\a.jpg"] });
    const entry = readJournal();
    expect(entry?.label).toBe("Moving 12 files");
    expect(entry?.paths).toHaveLength(1);
    closeJournal("run-1");
    expect(readJournal()).toBeNull();
  });

  it("is not closed by a different run", () => {
    beginJournal({ id: "run-1", kind: "arrange", label: "First", paths: [] });
    closeJournal("run-2");
    expect(readJournal()?.id).toBe("run-1");
  });

  it("ignores a corrupt entry instead of crashing at startup", () => {
    localStorage.setItem("arrangeit.journal.v1", "{{{");
    expect(readJournal()).toBeNull();
  });
});

describe("recent folders", () => {
  it("puts the newest first and does not repeat", () => {
    noteRecentFolder("C:\\One");
    noteRecentFolder("C:\\Two");
    const recent = noteRecentFolder("C:\\One");
    expect(recent[0]).toBe("C:\\One");
    expect(recent).toHaveLength(2);
  });

  it("can forget one", () => {
    noteRecentFolder("C:\\One");
    noteRecentFolder("C:\\Two");
    expect(forgetRecentFolder("C:\\One")).toEqual(["C:\\Two"]);
    expect(readRecentFolders()).toEqual(["C:\\Two"]);
  });
});

describe("exclusions", () => {
  it("matches a folder and everything under it, but not a sibling with a prefix", () => {
    const excluded = writeExcludedFolders(["C:\\Root\\Node Stuff"]);
    expect(isExcluded("C:\\Root\\Node Stuff\\a.js", excluded)).toBe(true);
    expect(isExcluded("C:\\Root\\Node Stuff", excluded)).toBe(true);
    expect(isExcluded("C:\\Root\\Node Stuff 2\\a.js", excluded)).toBe(false);
    expect(isExcluded("C:/Root/Node Stuff/b.js", excluded)).toBe(true);
  });

  it("dedupes and ignores empty entries", () => {
    expect(writeExcludedFolders(["C:\\a", "C:\\a", "  ", "C:\\b"])).toEqual(["C:\\a", "C:\\b"]);
    expect(readExcludedFolders()).toEqual(["C:\\a", "C:\\b"]);
  });

  it("excludes nothing when the list is empty", () => {
    expect(isExcluded("C:\\Root\\anything", [])).toBe(false);
  });
});
