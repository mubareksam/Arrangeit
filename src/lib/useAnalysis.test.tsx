// @vitest-environment jsdom
/**
 * The rule this hook exists for: a panel shows the last thing it knew, never
 * nothing, while the computer is still thinking. These tests are the acceptance
 * criterion from the bug report — "turning dry run off must never leave the panel
 * blank" — expressed where it can actually be enforced.
 */

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAnalysis } from "./useAnalysis";

afterEach(cleanup);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function Panel({ compute, deps }: { compute: () => string; deps: unknown[] }) {
  const { value, stale } = useAnalysis(compute, deps, "starting");
  return (
    <div>
      <span data-testid="value">{value}</span>
      <span data-testid="stale">{stale ? "analysing" : "ready"}</span>
    </div>
  );
}

describe("useAnalysis", () => {
  it("renders the initial value immediately, before any work", () => {
    render(<Panel compute={() => "heavy"} deps={[]} />);
    // Nothing has been computed yet: the panel is showing a real value, not nothing.
    expect(screen.getByTestId("value").textContent).toBe("starting");
    expect(screen.getByTestId("stale").textContent).toBe("analysing");
  });

  it("swaps in the computed value after the frame has had a chance to paint", () => {
    render(<Panel compute={() => "heavy"} deps={[]} />);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.getByTestId("value").textContent).toBe("heavy");
    expect(screen.getByTestId("stale").textContent).toBe("ready");
  });

  it("keeps the previous result while a new one is being computed", () => {
    const { rerender } = render(<Panel compute={() => "first"} deps={[1]} />);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.getByTestId("value").textContent).toBe("first");

    rerender(<Panel compute={() => "second"} deps={[2]} />);
    // The old answer stays on screen and the chip says work is happening.
    expect(screen.getByTestId("value").textContent).toBe("first");
    expect(screen.getByTestId("stale").textContent).toBe("analysing");

    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.getByTestId("value").textContent).toBe("second");
  });

  it("survives an analysis that throws, keeping the last good value", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(<Panel compute={() => "good"} deps={[1]} />);
    act(() => {
      vi.advanceTimersByTime(20);
    });
    rerender(
      <Panel
        compute={() => {
          throw new Error("bad folder");
        }}
        deps={[2]}
      />,
    );
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.getByTestId("value").textContent).toBe("good");
    expect(screen.getByTestId("stale").textContent).toBe("ready");
    error.mockRestore();
  });

  it("does not compute when the component goes away first", () => {
    const compute = vi.fn(() => "late");
    const { unmount } = render(<Panel compute={compute} deps={[1]} />);
    unmount();
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(compute).not.toHaveBeenCalled();
  });
});
