// @vitest-environment jsdom
/**
 * The Compare screen, driven the way a person drives it: pick two folders,
 * press Compare, filter, keep one side, confirm. The engine is covered by
 * compare.test.ts; this is about the screen telling the truth.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompareTab } from "./CompareTab";
import { compareFolders, comparePlan } from "../../lib/organizer/compare";
import type { AppFile } from "../../lib/organizer/types";

afterEach(cleanup);

let counter = 0;

function file(path: string, extra: Partial<AppFile> = {}): AppFile {
  counter += 1;
  const cut = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const name = path.slice(cut + 1);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  return {
    id: `ui${counter}`,
    name,
    path,
    folder: path.slice(0, cut),
    ext,
    size: 2048,
    kind: "document",
    modified: "2024-04-02T09:00:00",
    ...extra,
  };
}

function report() {
  const left = [
    file("C:\\Main\\Docs\\a.pdf", { hash: "1", size: 4000 }),
    file("C:\\Main\\Docs\\b.pdf", { hash: "2", size: 5000 }),
    file("C:\\Main\\Docs\\c.pdf", { hash: "3", size: 6000 }),
  ];
  const right = [
    file("D:\\Backup\\Docs\\a.pdf", { hash: "1", size: 4000 }),
    file("D:\\Backup\\Docs\\b.pdf", { hash: "9", size: 5000 }),
    file("D:\\Backup\\Elsewhere\\c-copy.pdf", { hash: "3", size: 6000 }),
  ];
  return { left, right, report: compareFolders("C:\\Main", "D:\\Backup", left, right) };
}

const folders = [
  { name: "Docs", path: "C:\\Main\\Docs", files: 3, bytes: 15_000 },
  { name: "Backup", path: "D:\\Backup", files: 3, bytes: 15_000 },
];

function setup(overrides: Partial<Parameters<typeof CompareTab>[0]> = {}) {
  const data = report();
  const props = {
    root: "C:\\Main",
    folders,
    left: "C:\\Main",
    right: "D:\\Backup",
    hashed: true,
    busy: false,
    report: data.report,
    analysable: true,
    plan: null,
    onLeft: vi.fn(),
    onRight: vi.fn(),
    onSwap: vi.fn(),
    onBrowse: vi.fn(),
    onHashed: vi.fn(),
    onCompare: vi.fn(),
    onKeep: vi.fn(),
    onConfirm: vi.fn(),
    onCancelPlan: vi.fn(),
    ...overrides,
  };
  render(<CompareTab {...props} />);
  return { ...props, data };
}

describe("CompareTab", () => {
  it("shows the verdict counts and the name clash", () => {
    setup();
    expect(screen.getByText("NAME CLASHES")).toBeTruthy();
    expect(screen.getAllByText(/name clash/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/files on both sides/i).length).toBeGreaterThan(0);
  });

  it("uses the engine's own report, not a second opinion", () => {
    const { data } = setup();
    const exact = data.report.pairs.filter((pair) => pair.verdict === "exact").length;
    // a.pdf and the moved c-copy.pdf are identical; b.pdf is the clash.
    expect(exact).toBe(2);
    expect(data.report.pairs.some((pair) => pair.rearranged)).toBe(true);
  });

  it("filters by verdict", () => {
    const { container } = render(
      <CompareTab
        root="C:\\Main"
        folders={folders}
        left="C:\\Main"
        right="D:\\Backup"
        hashed
        busy={false}
        report={report().report}
        analysable
        plan={null}
        onLeft={vi.fn()}
        onRight={vi.fn()}
        onSwap={vi.fn()}
        onBrowse={vi.fn()}
        onHashed={vi.fn()}
        onCompare={vi.fn()}
        onKeep={vi.fn()}
        onConfirm={vi.fn()}
        onCancelPlan={vi.fn()}
      />,
    );
    expect(container.querySelectorAll(".pairrow").length).toBe(3);
    fireEvent.click(screen.getByRole("button", { name: /clashes/i }));
    const rows = container.querySelectorAll(".pairrow");
    expect(rows.length).toBe(1);
    expect(rows[0].className).toContain("verdict-conflict");
  });

  it("offers keep-left and keep-right only when there is something to keep", () => {
    const { onKeep } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Keep left" }));
    expect(onKeep).toHaveBeenCalledWith("left");
    fireEvent.click(screen.getByRole("button", { name: "Keep right" }));
    expect(onKeep).toHaveBeenCalledWith("right");
  });

  it("previews a plan with the files it would recycle and the clashes it leaves", () => {
    const data = report();
    const plan = comparePlan(data.report, "left");
    const onConfirm = vi.fn();
    const onCancelPlan = vi.fn();
    render(
      <CompareTab
        root="C:\\Main"
        folders={folders}
        left="C:\\Main"
        right="D:\\Backup"
        hashed
        busy={false}
        report={data.report}
        analysable
        plan={plan}
        onLeft={vi.fn()}
        onRight={vi.fn()}
        onSwap={vi.fn()}
        onBrowse={vi.fn()}
        onHashed={vi.fn()}
        onCompare={vi.fn()}
        onKeep={vi.fn()}
        onConfirm={onConfirm}
        onCancelPlan={onCancelPlan}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: /preview the comparison plan/i });
    expect(dialog.textContent).toContain("Keep left");
    expect(dialog.textContent).toContain("name clash");
    fireEvent.click(screen.getByRole("button", { name: /recycle them/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(onCancelPlan).toHaveBeenCalledTimes(1);
  });

  it("asks for two folders before it can compare", () => {
    render(
      <CompareTab
        root="C:\\Main"
        folders={folders}
        left=""
        right=""
        hashed
        busy={false}
        report={null}
        analysable={false}
        plan={null}
        onLeft={vi.fn()}
        onRight={vi.fn()}
        onSwap={vi.fn()}
        onBrowse={vi.fn()}
        onHashed={vi.fn()}
        onCompare={vi.fn()}
        onKeep={vi.fn()}
        onConfirm={vi.fn()}
        onCancelPlan={vi.fn()}
      />,
    );
    expect(screen.getByText("Pick two folders")).toBeTruthy();
    expect((screen.getByRole("button", { name: /compare/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("choosing the two folders", () => {
  /** A controlled harness, the way App wires it: the select's value is the state. */
  function harness(initialLeft = "", initialRight = "") {
    function Fixture() {
      const [left, setLeft] = useState(initialLeft);
      const [right, setRight] = useState(initialRight);
      return (
        <CompareTab
          root="C:\\Main"
          folders={folders}
          recent={["E:\\Recent\\Shoot"]}
          left={left}
          right={right}
          hashed
          busy={false}
          report={null}
          analysable={Boolean(left && right)}
          plan={null}
          onLeft={setLeft}
          onRight={setRight}
          onSwap={vi.fn()}
          onBrowse={vi.fn()}
          onHashed={vi.fn()}
          onCompare={vi.fn()}
          onKeep={vi.fn()}
          onConfirm={vi.fn()}
          onCancelPlan={vi.fn()}
        />
      );
    }
    render(<Fixture />);
    return screen.getAllByRole("combobox") as HTMLSelectElement[];
  }

  it("shows the folder that was picked from the list", () => {
    const [leftSelect, rightSelect] = harness();
    fireEvent.change(leftSelect, { target: { value: "C:\\Main\\Docs" } });
    expect(leftSelect.value).toBe("C:\\Main\\Docs");
    fireEvent.change(rightSelect, { target: { value: "D:\\Backup" } });
    expect(rightSelect.value).toBe("D:\\Backup");
    // The sides stay independent.
    expect(leftSelect.value).toBe("C:\\Main\\Docs");
  });

  it("shows a folder picked outside the scanned tree instead of blanking", () => {
    // A native picker can return any folder; it has no option until we add one.
    const [leftSelect] = harness("E:\\Elsewhere\\Backup");
    expect(leftSelect.value).toBe("E:\\Elsewhere\\Backup");
    expect([...leftSelect.options].some((option) => option.value === "E:\\Elsewhere\\Backup")).toBe(true);
  });

  it("treats a trailing separator or different case as the same folder", () => {
    const [leftSelect] = harness("c:\\main\\docs\\");
    expect(leftSelect.value).toBe("C:\\Main\\Docs");
    expect([...leftSelect.options].filter((option) => /docs$/i.test(option.value))).toHaveLength(1);
  });

  it("shows recent folders and lets either side take one", () => {
    const [leftSelect, rightSelect] = harness();
    fireEvent.change(rightSelect, { target: { value: "E:\\Recent\\Shoot" } });
    expect(rightSelect.value).toBe("E:\\Recent\\Shoot");
    expect(leftSelect.value).toBe("");
  });

  it("names the mistake when both sides are the same folder", () => {
    harness("C:\\Main", "c:\\main\\");
    expect(screen.getByRole("status").textContent).toMatch(/same folder/i);
    const compare = screen.getByRole("button", { name: /^compare$/i }) as HTMLButtonElement;
    expect(compare.disabled).toBe(true);
  });
});
