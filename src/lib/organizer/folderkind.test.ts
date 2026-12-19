/**
 * Reading a folder for what it is. The cases are the folders people actually
 * have: a repo, a photoshoot, an edit, a session, a paperwork drawer — and the
 * untidy ones, which must be called Mixed rather than guessed at.
 */

import { describe, expect, it } from "vitest";
import { STYLE_PRESETS } from "./types";
import { readFolder, readFolders, suggestStyle } from "./folderkind";
import type { AppFile } from "./types";

let counter = 0;

function file(path: string, size = 1024): AppFile {
  counter += 1;
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  return {
    id: `k${counter}`,
    name,
    path,
    folder: path.slice(0, path.lastIndexOf("\\")),
    ext,
    size,
    kind: "other",
    modified: "2024-05-01T10:00:00",
  };
}

describe("readFolder", () => {
  it("recognises a repository, marker file and all", () => {
    const files = [
      file("C:\\Work\\app\\package.json"),
      file("C:\\Work\\app\\src\\main.tsx"),
      file("C:\\Work\\app\\src\\tabs\\App.tsx"),
      file("C:\\Work\\app\\vite.config.ts"),
      file("C:\\Work\\app\\README.md"),
    ];
    const read = readFolder(files, "C:\\Work\\app");
    expect(read.kind).toBe("code");
    expect(read.label).toBe("Code");
    expect(read.presetId).toBe("code");
    expect(read.evidence).toContain("package.json");
    expect(read.files).toBe(5);
  });

  it("reads a photoshoot as graphics even with subfolders in the way", () => {
    const files = [
      file("D:\\Shoots\\June\\IMG_0001.CR2"),
      file("D:\\Shoots\\June\\IMG_0002.CR2"),
      file("D:\\Shoots\\June\\selects\\IMG_0002.jpg"),
      file("D:\\Shoots\\June\\selects\\IMG_0003.jpg"),
    ];
    const read = readFolder(files, "D:\\Shoots\\June");
    expect(read.kind).toBe("graphics");
    expect(read.extensions[0].ext).toBe("cr2");
    expect(read.evidence).toContain("2 .cr2");
    expect(read.share).toBeGreaterThan(0.9);
  });

  it("reads an edit as video and a session as audio", () => {
    const edit = readFolder(
      [file("E:\\Films\\Cut\\film.prproj"), file("E:\\Films\\Cut\\clip.mov"), file("E:\\Films\\Cut\\clip2.mp4")],
      "E:\\Films\\Cut",
    );
    expect(edit.kind).toBe("video");
    expect(edit.presetId).toBe("video");

    const session = readFolder(
      [file("E:\\Music\\Song\\song.flp"), file("E:\\Music\\Song\\stem.wav"), file("E:\\Music\\Song\\take.aiff")],
      "E:\\Music\\Song",
    );
    expect(session.kind).toBe("audio");
  });

  it("reads scenes, paperwork and archives", () => {
    expect(
      readFolder([file("F:\\3D\\Robot\\robot.blend"), file("F:\\3D\\Robot\\robot.fbx")], "F:\\3D\\Robot").kind,
    ).toBe("scenes");
    expect(
      readFolder([file("C:\\Papers\\2024\\tax.pdf"), file("C:\\Papers\\2024\\receipts.xlsx")], "C:\\Papers\\2024").kind,
    ).toBe("documents");
    expect(
      readFolder([file("C:\\Old\\stuff.zip"), file("C:\\Old\\stuff.7z")], "C:\\Old").kind,
    ).toBe("archives");
  });

  it("calls a folder split between two kinds Mixed instead of picking one", () => {
    const read = readFolder(
      [file("C:\\Junk\\a.psd"), file("C:\\Junk\\b.png"), file("C:\\Junk\\c.pdf"), file("C:\\Junk\\d.docx")],
      "C:\\Junk",
    );
    expect(read.kind).toBe("mixed");
    expect(read.presetId).toBe("projects");
    expect(read.evidence).toMatch(/graphics \+ documents/i);
  });

  it("is honest about empty and unreadable folders", () => {
    expect(readFolder([], "C:\\Nothing").evidence).toBe("nothing here yet");
    const odd = readFolder([file("C:\\Odd\\thing.xyzzy"), file("C:\\Odd\\other.qqq")], "C:\\Odd");
    expect(odd.kind).toBe("mixed");
    expect(odd.evidence).toContain("2 files we can’t place");
  });

  it("does not count files from a sibling whose name starts the same way", () => {
    const read = readFolder([file("C:\\Work\\app-old\\main.ts"), file("C:\\Work\\app\\main.ts")], "C:\\Work\\app");
    expect(read.files).toBe(1);
  });

  it("handles forward slashes and a trailing separator", () => {
    const read = readFolder([file("C:/Work/app/main.rs"), file("C:/Work/app/lib.rs")], "C:\\Work\\app\\");
    expect(read.files).toBe(2);
    expect(read.kind).toBe("code");
  });

  it("reads many folders in one call", () => {
    const files = [file("C:\\A\\x.ts"), file("C:\\B\\y.psd")];
    const reads = readFolders(files, ["C:\\A", "C:\\B", "C:\\C"]);
    expect(reads["C:\\A"].kind).toBe("code");
    expect(reads["C:\\B"].kind).toBe("graphics");
    expect(reads["C:\\C"].files).toBe(0);
  });

  it("counts a file for every watched ancestor in one pass", () => {
    const files = [file("C:\\Work\\app\\src\\main.ts"), file("C:\\Work\\app\\docs\\readme.md")];
    const reads = readFolders(files, ["C:\\Work\\app", "C:\\Work\\app\\src"]);
    expect(reads["C:\\Work\\app"].files).toBe(2);
    expect(reads["C:\\Work\\app\\src"].files).toBe(1);
    expect(reads["C:\\Work\\app\\src"].kind).toBe("code");
  });

  it("agrees with reading the folders one by one", () => {
    const files = [
      file("C:\\A\\one\\x.psd"),
      file("C:\\A\\one\\y.png"),
      file("C:\\A\\two\\z.pdf"),
      file("C:\\A\\two\\deep\\w.docx"),
    ];
    const paths = ["C:\\A\\one", "C:\\A\\two", "C:\\A\\three"];
    const together = readFolders(files, paths);
    for (const path of paths) expect(together[path]).toEqual(readFolder(files, path));
  });
});

describe("suggestStyle", () => {
  const docsFolder = [
    file("C:\\Root\\Backup 2023\\a.docx"),
    file("C:\\Root\\Backup 2023\\b.pdf"),
  ];

  it("lets the folder's own name win over its contents", () => {
    const read = readFolder(docsFolder, "C:\\Root\\Backup 2023");
    const style = suggestStyle(read, "Backup 2023");
    expect(style.presetId).toBe("backup");
    expect(style.fromName).toBe(true);
    expect(style.reason).toMatch(/name says/i);
  });

  it("reads receipts as finance even though they are PDFs", () => {
    const read = readFolder([file("C:\\Root\\Receipts\\r1.pdf")], "C:\\Root\\Receipts");
    expect(suggestStyle(read, "Receipts").presetId).toBe("finance");
  });

  it("falls back to the contents when the name says nothing", () => {
    const read = readFolder(
      [file("C:\\Root\\Stuff\\a.psd"), file("C:\\Root\\Stuff\\b.psd"), file("C:\\Root\\Stuff\\c.png")],
      "C:\\Root\\Stuff",
    );
    const style = suggestStyle(read, "Stuff");
    expect(style.presetId).toBe("images");
    expect(style.fromName).toBe(false);
    expect(style.reason).toContain("graphics");
  });

  it("stays neutral for an even mix rather than guessing", () => {
    const read = readFolder(
      [file("C:\\Root\\Mixed\\a.psd"), file("C:\\Root\\Mixed\\b.pdf")],
      "C:\\Root\\Mixed",
    );
    expect(suggestStyle(read, "Mixed").presetId).toBe("projects");
  });

  it("only suggests presets that exist", () => {
    const names = ["Backup", "Receipts", "Footage", "Renders", "Fonts", "Scans", "Mixed", "Series", "Games", "Travel"];
    for (const name of names) {
      const read = readFolder([file(`C:\\Root\\${name}\\x.pdf`)], `C:\\Root\\${name}`);
      expect(STYLE_PRESETS.some((preset) => preset.id === suggestStyle(read, name).presetId)).toBe(true);
    }
  });
});
