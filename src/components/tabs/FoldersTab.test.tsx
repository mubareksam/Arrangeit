// @vitest-environment jsdom
/**
 * The Folder styles screen. Three things have to be true for it to be usable:
 * clicking a folder selects *that folder* (by path, not by name), the screen
 * says what the folder looks like it is for, and a style can be taken off again
 * — singly or everywhere.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FoldersTab } from "./FoldersTab";
import type { FolderEntry } from "../../lib/organizer/bridge";
import { STYLE_PRESETS, type FolderStyle } from "../../lib/organizer/types";
import type { AppFile } from "../../lib/organizer/types";

afterEach(cleanup);

let counter = 0;

function file(path: string, ext = ""): AppFile {
  counter += 1;
  const name = path.slice(path.lastIndexOf("\\") + 1);
  return {
    id: `f${counter}`,
    name,
    path,
    folder: path.slice(0, path.lastIndexOf("\\")),
    ext: ext || (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : ""),
    size: 4096,
    kind: "other",
    modified: "2024-05-01T10:00:00",
  };
}

const folders: FolderEntry[] = [
  { name: "app", path: "C:\\Work\\app", files: 3, bytes: 12_000 },
  { name: "Shoot", path: "C:\\Work\\Shoot", files: 2, bytes: 90_000 },
  { name: "Taxes", path: "C:\\Work\\Taxes", files: 0, bytes: 0 },
];

const files: AppFile[] = [
  file("C:\\Work\\app\\package.json"),
  file("C:\\Work\\app\\src\\main.tsx"),
  file("C:\\Work\\app\\src\\App.tsx"),
  file("C:\\Work\\Shoot\\a.psd"),
  file("C:\\Work\\Shoot\\b.psd"),
];

const appStyle: FolderStyle = {
  folder: "app",
  path: "C:\\Work\\app",
  glyph: "terminal",
  color: "#34d399",
  tooltip: "Repos & scripts",
  hideSystemFiles: true,
};

function setup(overrides: Partial<Parameters<typeof FoldersTab>[0]> = {}) {
  const props: Parameters<typeof FoldersTab>[0] = {
    folders,
    styles: { "C:\\Work\\app": appStyle },
    active: "C:\\Work\\app",
    setActive: vi.fn(),
    update: vi.fn(),
    onApply: vi.fn(),
    onReset: vi.fn(),
    onRefresh: vi.fn(),
    onPreset: vi.fn(),
    onAddFolder: vi.fn(),
    onAutoStyle: vi.fn(),
    autoBusy: false,
    steps: null,
    busy: false,
    root: "C:\\Work",
    canStyle: true,
    activeName: "app",
    onHideToggle: vi.fn(),
    styled: true,
    files,
    applied: new Set(["C:\\Work\\app"]),
    onRemoveAll: vi.fn(),
    removing: false,
    ...overrides,
  };
  const { container } = render(<FoldersTab {...props} />);
  return { ...props, container };
}

describe("FoldersTab", () => {
  it("selects the folder you clicked by its path", () => {
    const { setActive } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Shoot/ }));
    expect(setActive).toHaveBeenCalledWith("C:\\Work\\Shoot");
  });

  it("shows the selected folder's path, not just its name", () => {
    setup();
    expect(screen.getByText("C:\\Work\\app")).toBeTruthy();
  });

  it("names the best-fitting style and explains why, with one click to use it", () => {
    const { onPreset } = setup();
    expect(screen.getByText(/Best fit/i)).toBeTruthy();
    // "app" says code; the package.json inside agrees.
    expect(screen.getByText(/name says code/i)).toBeTruthy();
    expect(screen.getByText(/Contents: .*package\.json/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Use Code/i }));
    expect(onPreset).toHaveBeenCalledWith(STYLE_PRESETS.find((preset) => preset.id === "code"));
  });

  it("reads a photoshoot as photos", () => {
    setup({ active: "C:\\Work\\Shoot", activeName: "Shoot", styles: {}, styled: false, applied: new Set() });
    expect(screen.getByText(/Best fit/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Use Photos/i })).toBeTruthy();
  });

  it("falls back to what is inside when the name says nothing", () => {
    setup({
      folders: [{ name: "Stuff", path: "C:\\Work\\Stuff", files: 2, bytes: 100 }],
      files: [file("C:\\Work\\Stuff\\a.psd"), file("C:\\Work\\Stuff\\b.psd")],
      active: "C:\\Work\\Stuff",
      activeName: "Stuff",
      styles: {},
      styled: false,
      applied: new Set(),
    });
    expect(screen.getByText("Looks like Graphics")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Use Images/i })).toBeTruthy();
  });

  it("marks the suggested preset in the row so it can be found without reading", () => {
    const { container } = setup();
    const suggested = container.querySelector(".preset-chip[data-suggested=\"true\"]");
    expect(suggested?.textContent).toContain("Code");
  });

  it("removes the style from the selected folder", () => {
    const { onReset } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Remove style/i }));
    expect(onReset).toHaveBeenCalled();
  });

  it("cannot remove a style from a folder that has none", () => {
    setup({ styles: {}, styled: false, applied: new Set() });
    const remove = screen.getByRole("button", { name: /Remove style/i }) as HTMLButtonElement;
    expect(remove.disabled).toBe(true);
  });

  it("removes every style in one action, and says how many", () => {
    const { onRemoveAll } = setup({
      applied: new Set(["C:\\Work\\app", "C:\\Work\\Shoot"]),
      styles: { "C:\\Work\\app": appStyle, "C:\\Work\\Shoot": { ...appStyle, path: "C:\\Work\\Shoot" } },
    });
    const button = screen.getByRole("button", { name: /Remove all \(2\)/i });
    fireEvent.click(button);
    expect(onRemoveAll).toHaveBeenCalled();
  });

  it("hides 'Remove all' when nothing is styled", () => {
    setup({ applied: new Set(), styles: {}, styled: false });
    const button = screen.getByRole("button", { name: /Remove all/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it("says which folders are actually styled on disk", () => {
    const { container } = setup({ applied: new Set(["C:\\Work\\Shoot"]) });
    const tiles = [...container.querySelectorAll(".foldertile")];
    const shoot = tiles.find((tile) => tile.textContent?.includes("Shoot")) as HTMLElement;
    const app = tiles.find((tile) => tile.textContent?.includes("app")) as HTMLElement;
    expect(shoot.dataset.applied).toBe("true");
    expect(app.dataset.applied).toBe("false");
    expect(shoot.querySelector(".folder-done")).toBeTruthy();
  });

  it("shows what each folder looks like it is for, on the tile", () => {
    const { container } = setup();
    const html = container.innerHTML;
    expect(html).toContain("Code");
    expect(html).toContain("Graphics");
  });
});
