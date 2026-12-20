// @vitest-environment jsdom
/**
 * The Compare screen inside the real app, in the browser demo.
 *
 * This is the regression the user hit: choosing a folder left the field looking
 * empty, because the chosen path was not one of the dropdown's options. Driving
 * the whole app also covers the demo's stand-in for the Windows folder picker,
 * which the CompareTab unit tests cannot see.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "./App";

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
});

afterEach(cleanup);

async function openCompare() {
  // Compare lives under Clean since 2.10: seven tabs' worth of jobs in five.
  fireEvent.click(await screen.findByRole("tab", { name: "Clean" }));
  fireEvent.click(await screen.findByRole("tab", { name: /^Compare/ }));
  return {
    left: screen.getByRole("combobox", { name: "Left folder" }) as HTMLSelectElement,
    right: screen.getByRole("combobox", { name: "Right folder" }) as HTMLSelectElement,
  };
}

describe("Compare, driven like a person drives it", () => {
  it("fills each side from the dropdown, independently", async () => {
    render(<App />);
    const { left, right } = await openCompare();
    const options = [...left.options].map((option) => option.value).filter(Boolean);
    expect(options.length).toBeGreaterThan(2);

    fireEvent.change(left, { target: { value: options[0] } });
    expect(left.value).toBe(options[0]);
    expect(right.value).toBe("");

    fireEvent.change(right, { target: { value: options[1] } });
    expect(right.value).toBe(options[1]);
    expect(left.value).toBe(options[0]);
  });

  it("picks a folder without a native dialog, compares, and swaps", async () => {
    render(<App />);
    const { left, right } = await openCompare();

    fireEvent.click(screen.getByRole("button", { name: "Browse for the left folder" }));
    expect(left.value).not.toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Browse for the right folder" }));
    expect(right.value).not.toBe("");
    expect(left.value).not.toBe(right.value);

    fireEvent.click(screen.getByRole("button", { name: /^compare$/i }));
    await screen.findByText(/files on both sides/i, {}, { timeout: 8000 });

    const before = { left: left.value, right: right.value };
    fireEvent.click(screen.getByRole("button", { name: "Swap the two sides" }));
    expect(left.value).toBe(before.right);
    expect(right.value).toBe(before.left);
  });
});
