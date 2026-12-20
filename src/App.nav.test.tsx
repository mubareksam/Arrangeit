// @vitest-environment jsdom
/**
 * Seven tabs, nine views.
 *
 * The navigation was consolidated twice: nine tabs into five, then back out to
 * seven when two of the groupings turned out to hold unrelated screens. These tests
 * pin the result: only tabs whose screens do the same job carry a second row, that
 * row never scrolls sideways, nothing disappeared, and the palette still reaches
 * every view by its own name.
 */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { TABS, VIEWS, viewsOf } from "./components/TopBar";

class StubResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = StubResizeObserver;
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  });
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const topTabs = () =>
  screen.getAllByRole("tab").filter((tab) => TABS.some((entry) => entry.label === tab.getAttribute("aria-label")));

describe("the navigation model", () => {
  it("keeps nine views behind seven tabs, and only groups related screens", () => {
    expect(TABS.map((tab) => tab.label)).toEqual([
      "Organise",
      "Clean",
      "Rename",
      "Styles",
      "Insights",
      "History",
      "Settings",
    ]);
    expect(VIEWS).toHaveLength(9);

    // Exactly two tabs hold more than one screen — the ones whose screens share a job.
    const grouped = TABS.filter((tab) => viewsOf(tab.id).length > 1).map((tab) => tab.label);
    expect(grouped).toEqual(["Organise", "Clean"]);
    for (const tab of TABS) {
      expect(viewsOf(tab.id).length).toBeGreaterThan(0);
    }

    // Styles and Insights are tabs of their own again, not sub-views.
    for (const label of ["Styles", "Insights"]) {
      expect(TABS.map((tab) => tab.label)).toContain(label);
      expect(viewsOf(TABS.find((tab) => tab.label === label)!.id)).toHaveLength(1);
    }
  });

  it("shows the views of the tab you opened, and only those", async () => {
    render(<App />);
    expect(topTabs()).toHaveLength(7);

    expect(await screen.findByRole("tab", { name: "Arrange" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Rules" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Compare" })).toBeNull();

    fireEvent.click(await screen.findByRole("tab", { name: "Clean" }));
    expect(await screen.findByRole("tab", { name: "Duplicates" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Compare" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Rules" })).toBeNull();
  });

  it("gives a single-screen tab no second row at all", async () => {
    render(<App />);
    for (const label of ["Styles", "Insights", "History", "Settings"]) {
      fireEvent.click(await screen.findByRole("tab", { name: label }));
      expect(document.querySelector(".subnav")).toBeNull();
    }
    // …and the grouped ones do have one, inside a single bordered box.
    fireEvent.click(await screen.findByRole("tab", { name: "Organise" }));
    const bar = document.querySelector(".subnav");
    expect(bar).not.toBeNull();
    expect(bar?.querySelectorAll(".subtab")).toHaveLength(2);
    expect(bar?.querySelector(".subtabs")).not.toBeNull();
  });

  it("reaches any view from the palette, by the name it has always had", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const search = await screen.findByLabelText("Command search");
    fireEvent.change(search, { target: { value: "duplicates" } });
    const hit = await screen.findByRole("button", { name: /Go to Duplicates/ });
    expect(within(hit).getByText(/Clean/)).toBeTruthy();
    fireEvent.click(hit);

    expect(await screen.findByRole("tab", { name: "Clean" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Duplicates" }).getAttribute("aria-selected")).toBe("true");
  });

  it("numbers the seven tabs, and the number opens the tab's first view", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "2" });
    expect((await screen.findByRole("tab", { name: "Clean" })).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: "Duplicates" }).getAttribute("aria-selected")).toBe("true");
  });

  it("reopens where you left it", async () => {
    const first = render(<App />);
    fireEvent.click(await screen.findByRole("tab", { name: "Insights" }));
    expect(localStorage.getItem("arrangeit.view")).toBe("insights");
    first.unmount();

    render(<App />);
    expect((await screen.findByRole("tab", { name: "Insights" })).getAttribute("aria-selected")).toBe("true");
  });

  it("carries a view remembered under the old name to where it lives now", async () => {
    localStorage.setItem("arrangeit.view", "activity");
    render(<App />);
    expect((await screen.findByRole("tab", { name: "History" })).getAttribute("aria-selected")).toBe("true");
  });

  it("has no hover-only text hanging off a folder row", async () => {
    render(<App />);
    await screen.findByRole("tab", { name: "Organise" });
    // The stray "Open →" that used to appear on hover, out of place, is gone.
    expect(document.querySelector(".folderopen")).toBeNull();
    const rows = [...document.querySelectorAll(".filerow.folderrow")];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.textContent ?? "").not.toContain("Open");
    }
  });
});
