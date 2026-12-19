/**
 * The Compare engine decides things a person cares about, so the tests are
 * written as those questions: "is this a mirror?", "is this the same photo
 * re-saved?", "is this two different files with one name?"
 */

import { describe, expect, it } from "vitest";
import {
  compareFolderContents,
  compareFolders,
  comparePlan,
  compareStem,
  normalizeRoot,
  relativeFolder,
  sameRoot,
  scorePair,
} from "./compare";
import type { AppFile } from "./types";

let counter = 0;

function file(path: string, extra: Partial<AppFile> = {}): AppFile {
  counter += 1;
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const name = path.slice(cut + 1);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return {
    id: `c${counter}`,
    name,
    path,
    folder: path.slice(0, cut),
    ext,
    size: 4096,
    kind: "document",
    modified: "2024-04-02T09:00:00",
    ...extra,
  };
}

const LEFT = "C:\\Main";
const RIGHT = "D:\\Backup";

describe("relativeFolder", () => {
  it("strips the root and keeps the nested folders", () => {
    expect(relativeFolder("C:\\Main\\Photos\\2019\\a.jpg", LEFT)).toBe("Photos/2019");
    expect(relativeFolder("C:\\Main\\a.jpg", LEFT)).toBe("");
    expect(relativeFolder("D:\\Backup\\Photos\\a.jpg", RIGHT)).toBe("Photos");
  });
});

describe("compareStem", () => {
  it("ignores copy markers", () => {
    expect(compareStem("report (1).pdf")).toBe("report");
    expect(compareStem("report copy.pdf")).toBe("report");
    expect(compareStem("report.pdf")).toBe("report");
  });
});

describe("scorePair", () => {
  it("calls identical hashes exact", () => {
    const left = file("C:\\Main\\a.jpg", { hash: "aa", size: 100 });
    const right = file("D:\\Backup\\a.jpg", { hash: "aa", size: 100 });
    expect(scorePair(left, right)?.verdict).toBe("exact");
  });

  it("calls the same name with different content a conflict", () => {
    const left = file("C:\\Main\\a.jpg", { hash: "aa", size: 100 });
    const right = file("D:\\Backup\\a.jpg", { hash: "bb", size: 100 });
    const scored = scorePair(left, right);
    expect(scored?.verdict).toBe("conflict");
    expect(scored?.reasons.some((reason) => reason.kind === "hash")).toBe(true);
  });

  it("calls same name + same size without hashes the same content", () => {
    const left = file("C:\\Main\\a.png", { size: 90_000 });
    const right = file("D:\\Backup\\a.png", { size: 90_000 });
    expect(scorePair(left, right)?.verdict).toBe("same-content");
  });

  it("does not pair a big file with a tiny one of the same name", () => {
    const left = file("C:\\Main\\a.mp4", { size: 900_000_000, kind: "video" });
    const right = file("D:\\Backup\\a.mp4", { size: 90_000, kind: "video" });
    expect(scorePair(left, right)?.verdict).toBe("conflict");
  });

  it("pairs two renders of one cut by length", () => {
    const left = file("C:\\Main\\cut.mp4", { name: "cut.mp4", path: "C:\\Main\\cut.mp4", kind: "video", duration: 600, size: 90_000_000 });
    const right = file("D:\\Backup\\cut-export.mp4", {
      name: "cut-export.mp4",
      path: "D:\\Backup\\cut-export.mp4",
      kind: "video",
      duration: 601,
      size: 92_000_000,
    });
    const scored = scorePair(left, right);
    expect(scored?.verdict).toBe("probable");
    expect(scored?.reasons.some((reason) => reason.kind === "duration")).toBe(true);
  });

  it("refuses to pair unrelated files", () => {
    const left = file("C:\\Main\\holiday.jpg", { kind: "image", width: 4000, height: 3000 });
    const right = file("D:\\Backup\\invoice.pdf", { kind: "document" });
    expect(scorePair(left, right)).toBeNull();
  });
});

describe("compareFolders", () => {
  it("pairs a mirrored folder and reports no one-sided files", () => {
    const left = [file("C:\\Main\\Docs\\a.pdf", { hash: "1" }), file("C:\\Main\\Docs\\b.pdf", { hash: "2" })];
    const right = [file("D:\\Backup\\Docs\\a.pdf", { hash: "1" }), file("D:\\Backup\\Docs\\b.pdf", { hash: "2" })];
    const report = compareFolders(LEFT, RIGHT, left, right);
    expect(report.stats.exact).toBe(2);
    expect(report.stats.leftOnly).toBe(0);
    expect(report.stats.rightOnly).toBe(0);
    expect(report.folders[0].verdict).toBe("mirror");
    expect(report.headline).toContain("2 files on both sides");
  });

  it("sees the same files rearranged into another folder", () => {
    const left = [file("C:\\Main\\2019\\a.jpg", { hash: "1" }), file("C:\\Main\\2019\\b.jpg", { hash: "2" })];
    const right = [file("D:\\Backup\\Holiday\\a.jpg", { hash: "1" }), file("D:\\Backup\\Holiday\\b.jpg", { hash: "2" })];
    const report = compareFolders(LEFT, RIGHT, left, right);
    const rearranged = report.folders.find((folder) => folder.verdict === "rearranged");
    expect(rearranged?.left).toBe("2019");
    expect(rearranged?.right).toBe("Holiday");
    expect(report.pairs.every((pair) => pair.rearranged)).toBe(true);
  });

  it("reports a superset folder and the files only on one side", () => {
    const left = [
      file("C:\\Main\\Docs\\a.pdf", { hash: "1" }),
      file("C:\\Main\\Docs\\b.pdf", { hash: "2" }),
      file("C:\\Main\\Docs\\c.pdf", { hash: "3" }),
    ];
    const right = [file("D:\\Backup\\Docs\\a.pdf", { hash: "1" })];
    const report = compareFolders(LEFT, RIGHT, left, right);
    expect(report.stats.leftOnly).toBe(2);
    const folder = report.folders.find((row) => row.left === "Docs" && row.right === "Docs");
    // Left holds everything the right has, plus two files of its own.
    expect(folder?.verdict).toBe("superset");
    expect(folder?.note).toContain("plus 2 more");
  });

  it("flags a name clash and never plans it away", () => {
    const left = [file("C:\\Main\\Docs\\a.pdf", { hash: "1", size: 100 })];
    const right = [file("D:\\Backup\\Docs\\a.pdf", { hash: "9", size: 100 })];
    const report = compareFolders(LEFT, RIGHT, left, right);
    expect(report.stats.conflicts).toBe(1);
    const plan = comparePlan(report, "left");
    expect(plan.removals).toHaveLength(0);
    expect(plan.skippedConflicts).toBe(1);
    expect(report.headline).toContain("name clash");
  });

  it("plans keep-left and keep-right from the same report", () => {
    const left = [file("C:\\Main\\a.pdf", { hash: "1", size: 500 }), file("C:\\Main\\b.pdf", { hash: "2", size: 700 })];
    const right = [file("D:\\Backup\\a.pdf", { hash: "1", size: 500 }), file("D:\\Backup\\b.pdf", { hash: "2", size: 700 })];
    const report = compareFolders(LEFT, RIGHT, left, right);
    const keepLeft = comparePlan(report, "left");
    const keepRight = comparePlan(report, "right");
    expect(keepLeft.removals.map((f) => f.path)).toEqual(right.map((f) => f.path));
    expect(keepRight.removals.map((f) => f.path)).toEqual(left.map((f) => f.path));
    expect(keepLeft.bytes).toBe(1200);
    expect(keepRight.bytes).toBe(1200);
  });

  it("says so when nothing matches", () => {
    const report = compareFolders(
      LEFT,
      RIGHT,
      [file("C:\\Main\\a.pdf", { hash: "1" })],
      [file("D:\\Backup\\z.pdf", { hash: "9" })],
    );
    expect(report.pairs).toHaveLength(0);
    expect(report.headline.toLowerCase()).toContain("nothing in common");
  });

  it("handles empty sides without throwing", () => {
    const report = compareFolders(LEFT, RIGHT, [], []);
    expect(report.stats.leftFiles).toBe(0);
    expect(report.pairs).toHaveLength(0);
    expect(report.folders).toHaveLength(0);
  });
});

describe("compareFolderContents", () => {
  it("marks a folder with identical content under a different name as rearranged", () => {
    const left = [file("C:\\Main\\A\\x.jpg", { hash: "1" }), file("C:\\Main\\A\\y.jpg", { hash: "2" })];
    const right = [file("D:\\Backup\\B\\x.jpg", { hash: "1" }), file("D:\\Backup\\B\\y.jpg", { hash: "2" })];
    const folders = compareFolderContents(LEFT, left, RIGHT, right);
    expect(folders[0].verdict).toBe("rearranged");
  });

  it("does not call two folders with one shared file a match", () => {
    const left = [file("C:\\Main\\A\\x.jpg", { hash: "1" }), file("C:\\Main\\A\\y.jpg", { hash: "2" })];
    const right = [file("D:\\Backup\\B\\x.jpg", { hash: "1" }), file("D:\\Backup\\B\\z.jpg", { hash: "3" })];
    const folders = compareFolderContents(LEFT, left, RIGHT, right);
    expect(folders.every((folder) => folder.verdict !== "rearranged")).toBe(true);
  });
});

describe("normalizeRoot", () => {
  it("gives one folder one spelling", () => {
    expect(normalizeRoot("C:\\Backup\\")).toBe("C:\\Backup");
    expect(normalizeRoot("C:/Backup")).toBe("C:\\Backup");
    expect(normalizeRoot("C:\\\\Backup\\Photos")).toBe("C:\\Backup\\Photos");
    expect(normalizeRoot("  C:\\Backup  ")).toBe("C:\\Backup");
  });

  it("leaves the shortest real roots alone", () => {
    expect(normalizeRoot("C:\\")).toBe("C:\\");
    expect(normalizeRoot("\\\\server\\share\\")).toBe("\\\\server\\share");
    expect(normalizeRoot("D:")).toBe("D:");
    expect(normalizeRoot("")).toBe("");
  });

  it("drops verbatim prefixes a picker may add for long paths", () => {
    expect(normalizeRoot("\\\\?\\C:\\very\\long\\path")).toBe("C:\\very\\long\\path");
    expect(normalizeRoot("\\\\?\\UNC\\server\\share\\x")).toBe("\\\\server\\share\\x");
  });

  it("keeps the case the user chose", () => {
    expect(normalizeRoot("C:\\Photos")).toBe("C:\\Photos");
  });
});

describe("sameRoot", () => {
  it("matches one folder written two ways", () => {
    expect(sameRoot("C:\\Backup", "c:/backup/")).toBe(true);
    expect(sameRoot("C:\\Backup", "C:\\Backup")).toBe(true);
  });

  it("does not match two folders that merely start alike", () => {
    expect(sameRoot("C:\\Backup", "C:\\Backup2")).toBe(false);
    expect(sameRoot("C:\\Backup", "D:\\Backup")).toBe(false);
  });
});
