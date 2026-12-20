// @vitest-environment jsdom
/**
 * Five tabs, nine views.
 *
 * The 2.10 navigation consolidated nine tabs into five jobs. These tests hold the
 * two promises that consolidation has to keep: nothing disappeared, and nothing
 * takes more clicking to reach than it used to — the palette still lists every view
 * by its own name, and a remembered view reopens where you left it.
 */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { TABS, VIEWS } from "./components/TopBar";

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
  it("keeps nine views behind five tabs, and every view under exactly one", () => {
    expect(TABS.map((tab) => tab.label)).toEqual(["Organise", "Clean", "Rename", "History", "Settings"]);
    expect(VIEWS).toHaveLength(9);
    for (const tab of TABS) {
      expect(VIEWS.filter((view) => view.tab === tab.id).length).toBeGreaterThan(0);
    }
    // The old names are all still there as views.
    const labels = VIEWS.map((view) => view.label);
    for (const label of ["Plan", "Rules", "Styles", "Duplicates", "Compare", "Rename", "Activity", "Insights", "Settings"]) {
      expect(labels).toContain(label);
    }
  });

  it("shows the views of the tab you opened, and only those", async () => {
    render(<App />);
    expect(topTabs()).toHaveLength(5);

    // Organise: three views.
    expect(await screen.findByRole("tab", { name: /^Plan/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Rules/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Styles/ })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /^Compare/ })).toBeNull();

    fireEvent.click(await screen.findByRole("tab", { name: "Clean" }));
    expect(await screen.findByRole("tab", { name: /^Duplicates/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Compare/ })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: /^Rules/ })).toBeNull();
  });

  it("keeps Rename and Settings as one screen each — no bar to read", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("tab", { name: "Rename" }));
    expect(screen.queryByRole("tab", { name: /^Rename —/ })).toBeNull();
    expect(document.querySelector(".subnav")).toBeNull();
    expect(screen.getByRole("tab", { name: /^Rename$/ })).toBeTruthy();
  });

  it("reaches any view from the palette, by the name it has always had", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    const search = await screen.findByLabelText("Command search");
    fireEvent.change(search, { target: { value: "duplicates" } });
    const hit = await screen.findByRole("button", { name: /Go to Duplicates/ });
    expect(within(hit).getByText(/Clean/)).toBeTruthy();
    fireEvent.click(hit);

    // Landing on a view also selects its tab and its sub-tab.
    expect(await screen.findByRole("tab", { name: "Clean" })).toBeTruthy();
    const duplicates = screen.getByRole("tab", { name: /^Duplicates/ });
    expect(duplicates.getAttribute("aria-selected")).toBe("true");
  });

  it("numbers the five tabs, and the number opens the tab's first view", async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: "2" });
    const clean = await screen.findByRole("tab", { name: "Clean" });
    expect(clean.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: /^Duplicates/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("reopens where you left it", async () => {
    const first = render(<App />);
    fireEvent.click(await screen.findByRole("tab", { name: "History" }));
    fireEvent.click(await screen.findByRole("tab", { name: /^Insights/ }));
    expect(localStorage.getItem("arrangeit.view")).toBe("insights");
    first.unmount();

    render(<App />);
    expect((await screen.findByRole("tab", { name: "History" })).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: /^Insights/ }).getAttribute("aria-selected")).toBe("true");
  });
});
