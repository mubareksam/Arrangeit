// @vitest-environment jsdom
/**
 * The planners that decide what the app says about a folder. None of them touch
 * the disk, so each test is the question the user is really asking: "is this
 * empty folder junk?", "do these files belong to one project?", "is this folder
 * protected?", "did my settings survive an export/import?".
 */

import { beforeEach, describe, expect, it } from "vitest";
import { classifyEmptyFolders } from "./empty";
import { buildTree } from "./tree";
import { detectNamingIssues } from "./naming";
import { detectProjects, projectKey, scatteredProjects } from "./projects";
import { buildHousePlan, reshapeHouse } from "./house";
import { findProtection, protectionLabel } from "./protections";
import { clearSettingsCache, defaultSettings, exportAll, importAll, readSettings, writeSettings } from "./settings";
import type { AppFile } from "./types";

let counter = 0;

function file(path: string, extra: Partial<AppFile> = {}): AppFile {
  counter += 1;
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const name = path.slice(cut + 1);
  const dot = name.lastIndexOf(".");
  return {
    id: `pl${counter}`,
    name,
    path,
    folder: path.slice(0, cut).split(/[\\/]/).pop() ?? "",
    ext: dot > 0 ? name.slice(dot + 1).toLowerCase() : "",
    size: 2048,
    kind: "document",
    modified: "2024-03-01T09:00:00",
    ...extra,
  };
}

const ROOT = "C:\\Root";

/* ------------------------------------------------------------------ */

describe("empty folders", () => {
  const tree = buildTree(
    [file("C:\\Root\\Photos\\a.jpg")],
    ROOT,
    ["Old Renders", "Scratch", "src", "assets", "Photos"],
  );

  it("calls abandoned folders junk but leaves scaffolding alone", () => {
    const report = classifyEmptyFolders(tree, { scaffoldNames: ["src", "assets"] });
    const junk = report.junk.map((folder) => folder.rel);
    expect(junk).toEqual(expect.arrayContaining(["Old Renders", "Scratch"]));
    expect(junk).not.toContain("src");
    expect(junk).not.toContain("assets");
  });

  it("remembers folders the user asked to keep", () => {
    const report = classifyEmptyFolders(tree, { keep: ["Scratch"] });
    expect(report.junk.map((folder) => folder.rel)).not.toContain("Scratch");
    expect(report.kept.map((folder) => folder.rel)).toContain("Scratch");
  });

  it("honours a skip callback, so protected folders are never questioned", () => {
    const report = classifyEmptyFolders(tree, { skip: (rel) => rel === "Old Renders" });
    expect(report.junk.map((folder) => folder.rel)).not.toContain("Old Renders");
  });
});

describe("naming", () => {
  it("notices three ways of separating the same kind of name", () => {
    // Four names per convention: one odd file is not a habit worth reporting.
    const files = [
      ...["a", "b", "c", "d"].map((stem) => file(`C:\\Root\\my-${stem}-file.pdf`)),
      ...["a", "b", "c", "d"].map((stem) => file(`C:\\Root\\my ${stem} file.pdf`)),
      ...["a", "b", "c", "d"].map((stem) => file(`C:\\Root\\my_${stem}_file.pdf`)),
    ];
    const issues = detectNamingIssues(files);
    const separators = issues.find((issue) => issue.kind === "separators");
    expect(separators).toBeDefined();
    expect(separators?.formats.length).toBeGreaterThan(1);
  });

  it("says nothing about a folder with one consistent name", () => {
    const files = [file("C:\\Root\\a-report.pdf"), file("C:\\Root\\b-report.pdf")];
    expect(detectNamingIssues(files)).toHaveLength(0);
  });
});

describe("projects", () => {
  it("uses the first meaningful word of a name as the project", () => {
    expect(projectKey(file("C:\\Root\\acme_logo.png"))).toBe("acme");
    expect(projectKey(file("C:\\Root\\IMG_0421.jpg"))).toBe("");
  });

  it("groups one client's files across folders and kinds", () => {
    const files = [
      file("C:\\Root\\Inbox\\acme_brief.pdf", { modified: "2024-03-01T09:00:00" }),
      file("C:\\Root\\Downloads\\acme_logo.png", { kind: "image", modified: "2024-03-02T09:00:00" }),
      file("C:\\Root\\Design\\acme_deck.pdf", { modified: "2024-03-03T09:00:00" }),
      file("C:\\Root\\Inbox\\random.pdf", { modified: "2024-03-04T09:00:00" }),
    ];
    const clusters = detectProjects(files, ROOT);
    const acme = clusters.find((cluster) => cluster.key === "acme");
    expect(acme).toBeDefined();
    expect(acme?.files.length).toBe(3);
    expect(acme?.scattered).toBe(true);
    expect(scatteredProjects(clusters).map((cluster) => cluster.key)).toContain("acme");
  });

  it("never calls a single file a project", () => {
    const clusters = detectProjects([file("C:\\Root\\only_brief.pdf")], ROOT);
    expect(clusters).toHaveLength(0);
  });

  it("stays fast on a big folder — the sampling answers the same question", () => {
    const words = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"];
    // The extension must vary independently of the word, or every bucket ends up
    // single-typed and the "two file types" rule (correctly) rejects it.
    const files = Array.from({ length: 4_000 }, (_, index) => {
      const document = Math.floor(index / words.length) % 2 === 0;
      return file(`C:\\Root\\B${index % 20}\\${words[index % words.length]}_v${index % 7}.${document ? "pdf" : "png"}`, {
        kind: document ? "document" : "image",
      });
    });
    const started = performance.now();
    const clusters = detectProjects(files, ROOT);
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(clusters.length).toBeGreaterThan(0);
  });
});

describe("protection", () => {
  it("protects a folder and, by default, everything inside it", () => {
    const entries = [{ id: "p1", path: "C:\\Root\\Clients", reason: "Delivered work", createdAt: "2026-01-01T00:00:00", source: "user" as const, shallow: false }];
    expect(findProtection("C:\\Root\\Clients\\Acme\\a.pdf", entries)?.id).toBe("p1");
    expect(findProtection("C:\\Root\\Clients2\\a.pdf", entries)).toBeNull();
  });

  it("can protect only the folder itself", () => {
    const entries = [{ id: "p1", path: "C:\\Root\\Clients", reason: "Delivered work", createdAt: "2026-01-01T00:00:00", source: "user" as const, shallow: true }];
    expect(findProtection("C:\\Root\\Clients", entries)?.id).toBe("p1");
    expect(findProtection("C:\\Root\\Clients\\Acme\\a.pdf", entries)).toBeNull();
  });

  it("always protects the system folders", () => {
    const entry = findProtection("C:\\Users\\Sam\\AppData\\Local\\Temp\\a.tmp", []);
    expect(entry).not.toBeNull();
    expect(entry?.id).toContain("system");
    expect(protectionLabel(entry!)).toBe("appdata");
  });
});

describe("settings", () => {
  beforeEach(() => {
    localStorage.clear();
    clearSettingsCache();
  });

  it("starts from the defaults and keeps what is written", () => {
    const base = readSettings();
    expect(base.learning.templateThreshold).toBe(0.7);
    writeSettings({ ...base, insights: { ...base.insights, staleDays: 180 } });
    clearSettingsCache();
    expect(readSettings().insights.staleDays).toBe(180);
  });

  it("round-trips through export and import", () => {
    const base = defaultSettings();
    base.protection.entries = [
      { id: "p1", path: "C:\\Clients", reason: "mine", createdAt: "2026-01-01T00:00:00", source: "user" as const },
    ];
    const json = exportAll(base);
    clearSettingsCache();
    const imported = importAll(json);
    expect(imported.ok).toBe(true);
    expect(readSettings().protection.entries[0]?.path).toBe("C:\\Clients");
  });

  it("refuses rubbish instead of wiping what is there", () => {
    writeSettings({ ...defaultSettings(), learning: { ...defaultSettings().learning, templateThreshold: 0.9 } });
    clearSettingsCache();
    const result = importAll("{ not json");
    expect(result.ok).toBe(false);
    clearSettingsCache();
    expect(readSettings().learning.templateThreshold).toBe(0.9);
  });
});

describe("house shapes", () => {
  const files = [
    file("C:\\Root\\sfx typo\\a.wav", { kind: "audio" }),
    file("C:\\Root\\sfx fx\\b.wav", { kind: "audio" }),
    file("C:\\Root\\invoices\\c.pdf", { kind: "document" }),
    file("C:\\Root\\site\\d.ts", { kind: "code" }),
  ];
  const tree = buildTree(files, ROOT);
  const plan = buildHousePlan(files, ROOT, tree);

  it("stands one root by default: Organised/Area/Leaf", () => {
    const targets = plan.moves.map((move) => move.target).sort();
    expect(targets.every((target) => target.startsWith("Organised/"))).toBe(true);
    expect(targets.some((target) => target.split("/").length >= 2)).toBe(true);
  });

  it("can put the areas themselves at the top", () => {
    const shaped = reshapeHouse(plan, "areas", tree);
    expect(shaped.rootRel).toBe("");
    expect(shaped.moves.length).toBeGreaterThan(0);
    for (const move of shaped.moves) {
      expect(move.target.startsWith("Organised/")).toBe(false);
      expect(move.to.startsWith("Organised/")).toBe(false);
    }
    // Every area is still represented.
    const tops = new Set(shaped.moves.map((move) => move.target.split("/")[0]));
    expect([...tops].every((top) => plan.areas.some((area) => area.name === top))).toBe(true);
  });

  it("can flatten to one level under the root", () => {
    const shaped = reshapeHouse(plan, "flat", tree);
    expect(shaped.moves.length).toBeGreaterThan(0);
    for (const move of shaped.moves) {
      expect(move.to).toBe("Organised");
      expect(move.target.split("/")).toHaveLength(2);
    }
    expect(shaped.areas.every((area) => area.leaves.length === 0)).toBe(true);
  });

  it("refuses a move that would land on a name that is already there", () => {
    const clashTree = buildTree([...files, file("C:\\Root\\Media\\old.mp4", { kind: "video" })], ROOT);
    const clashPlan = buildHousePlan([...files, file("C:\\Root\\Media\\old.mp4", { kind: "video" })], ROOT, clashTree);
    const shaped = reshapeHouse(clashPlan, "areas", clashTree);
    expect(shaped.stays.some((stay) => /already exists at the top/.test(stay.reason))).toBe(true);
  });

  it("leaves the rooted plan untouched", () => {
    expect(reshapeHouse(plan, "rooted", tree)).toBe(plan);
  });
});
