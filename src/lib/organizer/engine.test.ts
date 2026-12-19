/**
 * The planner is pure, so it can be tested without a browser, a folder or Rust.
 * These are the cases that broke the app in the field: copies that must group,
 * copies that must *not* group, and the size at which the maths used to freeze
 * the window.
 */

import { describe, expect, it } from "vitest";
import {
  buildInsights,
  findDuplicates,
  normalizeStem,
  pickKeeper,
  similarity,
  similarityBuckets,
} from "./engine";
import type { AppFile } from "./types";

let counter = 0;

/** Minimal AppFile; only the fields each test cares about are passed in. */
function file(name: string, extra: Partial<AppFile> = {}): AppFile {
  counter += 1;
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return {
    id: `t${counter}`,
    name,
    path: `C:\\Root\\${name}`,
    folder: "Root",
    ext,
    size: 1024,
    kind: "document",
    modified: "2024-05-01T10:00:00",
    ...extra,
  };
}

describe("normalizeStem", () => {
  it("strips copy suffixes and versions", () => {
    expect(normalizeStem("invoice (2).pdf")).toBe("invoice");
    expect(normalizeStem("invoice copy.pdf")).toBe("invoice");
    expect(normalizeStem("invoice copy 2.pdf")).toBe("invoice");
    // Underscored suffixes are not stripped: "_" is a word character, so the
    // "final" here is part of the name the user typed. Kept as documented.
    expect(normalizeStem("invoice_final.pdf")).toBe("invoice final");
  });
});

describe("similarity", () => {
  it("scores the same stem at 100 and unrelated stems low", () => {
    expect(similarity("invoice march", "invoice march")).toBe(100);
    expect(similarity("invoice march", "holiday photo")).toBeLessThan(40);
  });
});

describe("similarityBuckets", () => {
  it("groups a copy with its original and leaves strangers apart", () => {
    const files = [
      file("invoice-march.pdf"),
      file("invoice-march (1).pdf"),
      file("invoice-march (2).pdf"),
      file("holiday-beach.jpg"),
      file("tax-return-2023.pdf"),
    ];
    const buckets = similarityBuckets(files, 85);
    const invoice = [...buckets.values()].find((list) => list.some((f) => f.name === "invoice-march.pdf"));
    expect(invoice?.map((f) => f.name).sort()).toEqual([
      "invoice-march (1).pdf",
      "invoice-march (2).pdf",
      "invoice-march.pdf",
    ]);
    const holiday = [...buckets.values()].find((list) => list.some((f) => f.name === "holiday-beach.jpg"));
    expect(holiday).toHaveLength(1);
  });

  it("never returns an empty label", () => {
    const buckets = similarityBuckets([file("a.pdf"), file("b.pdf")], 90);
    for (const label of buckets.keys()) expect(label.trim().length).toBeGreaterThan(0);
  });
});

describe("findDuplicates", () => {
  const all = { byHash: true, byName: true, byAudio: true, byImage: true, byVisual: false, fuzzy: 80 };

  it("groups byte-identical files and only them", () => {
    const a = file("beach.jpg", { hash: "abc", size: 5000 });
    const b = file("beach-copy.jpg", { hash: "abc", size: 5000 });
    const c = file("beach-edit.jpg", { hash: "def", size: 5001 });
    const groups = findDuplicates([a, b, c], all);
    const exact = groups.filter((group) => group.match === "exact");
    expect(exact).toHaveLength(1);
    expect(exact[0].files.map((f) => f.id).sort()).toEqual([a.id, b.id].sort());
    expect(exact[0].confidence).toBe(100);
    expect(exact[0].reclaimable).toBe(5000);
  });

  it("keeps similarly-named files 25× apart in size out of the group", () => {
    const small = file("quarterly report.pdf", { size: 4_000 });
    const huge = file("quarterly report notes.pdf", { size: 400_000, path: "C:\\Root\\other\\quarterly report notes.pdf" });
    const groups = findDuplicates([small, huge], all);
    const members = groups.flatMap((group) => group.files.map((f) => f.id));
    // A name score of 85 would normally qualify — the size gap is what rules it out.
    expect(members).not.toContain(huge.id);
  });

  it("treats two renders of the same cut as duplicates by duration", () => {
    const first = file("cut-a.mp4", { kind: "video", duration: 612, size: 90_000_000 });
    const second = file("cut-a-export.mp4", { kind: "video", duration: 613, size: 91_000_000 });
    const groups = findDuplicates([first, second], all);
    expect(groups.some((group) => group.match === "video" && group.files.length === 2)).toBe(true);
  });

  it("chains three copies into one group, not two pairs", () => {
    const a = file("photo.jpg", { kind: "image", width: 4000, height: 3000, size: 5_000_000 });
    const b = file("photo copy.jpg", { kind: "image", width: 4000, height: 3000, size: 5_000_000 });
    const c = file("photo-2.jpg", { kind: "image", width: 4000, height: 3000, size: 5_002_000 });
    const groups = findDuplicates([a, b, c], all);
    const group = groups.find((candidate) => candidate.files.length === 3);
    expect(group).toBeDefined();
    expect(group?.files.map((f) => f.id).sort()).toEqual([a.id, b.id, c.id].sort());
  });

  it("never puts the same file in two groups", () => {
    const files = Array.from({ length: 40 }, (_, index) =>
      file(`photo-${index % 4}.jpg`, { kind: "image", width: 1920, height: 1080, size: 400_000 + (index % 4) }),
    );
    const groups = findDuplicates(files, all);
    const seen = new Set<string>();
    for (const group of groups) {
      for (const member of group.files) {
        expect(seen.has(member.id)).toBe(false);
        seen.add(member.id);
      }
    }
  });
});

describe("pickKeeper", () => {
  it("prefers the highest resolution copy", () => {
    const small = file("a.jpg", { kind: "image", width: 800, height: 600, size: 100 });
    const large = file("b.jpg", { kind: "image", width: 4000, height: 3000, size: 900 });
    const group = {
      id: "g",
      label: "a.jpg",
      match: "exact" as const,
      confidence: 100,
      size: 100,
      files: [small, large],
      reclaimable: 100,
    };
    expect(pickKeeper(group).id).toBe(large.id);
  });
});

describe("buildInsights", () => {
  it("is deterministic for the same input", () => {
    const files = [file("a.jpg", { hash: "h", size: 900, kind: "image" }), file("b.jpg", { hash: "h", size: 900, kind: "image" })];
    const groups = findDuplicates(files, { byHash: true, byName: true, byAudio: false, byImage: false, byVisual: false, fuzzy: 80 });
    const first = buildInsights(files, [], groups, new Set());
    const second = buildInsights(files, [], groups, new Set());
    expect(second.map((insight) => insight.id)).toEqual(first.map((insight) => insight.id));
  });
});

/**
 * The freeze that made the window go blank: `buildInsights` on 20 000 files took
 * over five minutes. The budget below is deliberately loose — CI machines are
 * slow and shared — but it is nowhere near the old behaviour, so the regression
 * cannot come back unnoticed.
 */
describe("performance", () => {
  const WORDS = ["invoice", "photo", "report", "export", "holiday", "logo", "scan", "budget"];
  const KINDS: [string, AppFile["kind"]][] = [
    [".jpg", "image"],
    [".pdf", "document"],
    [".mp3", "audio"],
    [".mp4", "video"],
    [".zip", "archive"],
  ];

  const makeFiles = (count: number): AppFile[] =>
    Array.from({ length: count }, (_, index) => {
      const [ext, kind] = KINDS[index % KINDS.length];
      const name = `${WORDS[index % WORDS.length]}-${WORDS[(index * 3) % WORDS.length]}-${index % 89}${ext}`;
      const folder = `Root/Batch ${index % 40}`;
      return {
        id: `p${index}`,
        name,
        path: `${folder}/${name}`,
        folder,
        ext,
        size: 1024 * (10 + (index % 900)),
        kind,
        modified: new Date(2021 + (index % 4), index % 12, 1 + (index % 27)).toISOString(),
        hash: index % 17 === 0 ? `h${index % 5}` : undefined,
        width: kind === "image" ? 1920 : undefined,
        height: kind === "image" ? 1080 : undefined,
      };
    });

  it("plans 20 000 files in well under a second of work per 2 000", () => {
    const files = makeFiles(20_000);
    const folderMap = new Map<string, { name: string; files: number; bytes: number }>();
    for (const entry of files) {
      const row = folderMap.get(entry.folder) ?? { name: entry.folder, files: 0, bytes: 0 };
      row.files += 1;
      row.bytes += entry.size;
      folderMap.set(entry.folder, row);
    }

    const started = performance.now();
    const groups = findDuplicates(files, { byHash: true, byName: true, byAudio: true, byImage: true, byVisual: false, fuzzy: 80 });
    const buckets = similarityBuckets(files, 85);
    const insights = buildInsights(files, [...folderMap.values()], groups, new Set());
    const elapsed = performance.now() - started;

    expect(groups.length).toBeGreaterThan(0);
    expect(buckets.size).toBeGreaterThan(0);
    expect(insights.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(6_000);
  }, 30_000);
});
