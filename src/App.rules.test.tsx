// @vitest-environment jsdom
/**
 * Rules, driven through the real app.
 *
 * The unit tests prove the engine and the tab; this proves the wiring between them
 * and the rest of the window — that a stored rule is read on start, that a check
 * fills the preview from a scan, that filing goes through History, and that the run
 * can be taken back like any other action.
 */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { DEMO_ROOT } from "./lib/organizer/mockData";
import type { AutoRule } from "./lib/organizer/rules";

class StubResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const storedRule: AutoRule = {
  id: "rule-pdf-demo",
  name: "Papers",
  enabled: true,
  watch: [DEMO_ROOT],
  subfolders: true,
  match: "all",
  conditions: [{ id: "c1", field: "ext", op: "is", value: "pdf" }],
  action: { type: "move", folder: "Papers" },
  onConflict: "rename",
};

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
  localStorage.setItem("arrangeit.autoRules", JSON.stringify([storedRule]));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Rules inside the app", () => {
  it("reads the stored rule, previews what it would file, and files it on request", async () => {
    render(<App />);

    fireEvent.click(await screen.findByRole("tab", { name: /rules/i }));
    expect(await screen.findByText("If extension is pdf → move it to Papers")).toBeTruthy();

    // The tab checks the watched folders on its own, so the preview is already there.
    const panel = await screen.findByLabelText("What the rules would do now", {}, { timeout: 12000 });
    const count = panel.querySelector(".pvcount")?.textContent ?? "";
    const files = Number(/(\d+) file/.exec(count)?.[1] ?? "0");
    expect(files).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: new RegExp(`File ${files} file`) }));

    await waitFor(
      () => expect(screen.getAllByText(new RegExp(`Rules: ${files} filed`)).length).toBeGreaterThan(0),
      { timeout: 12000 },
    );

    // History keeps the run, which is what makes the next step possible.
    fireEvent.click(screen.getByRole("tab", { name: /history/i }));
    expect((await screen.findAllByText(new RegExp(`Rules: ${files} filed`))).length).toBeGreaterThan(0);

    // …and the run is one undo, like every other action in the app.
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    await waitFor(() => expect(screen.getAllByText(/Undone —/).length).toBeGreaterThan(0), { timeout: 8000 });
  }, 30000);
});
