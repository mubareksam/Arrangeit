/**
 * Expensive, pure analysis that must never block the first paint.
 *
 * The symptom this fixes: a folder with a few thousand files froze the window
 * for seconds while the Insights panel recomputed, and because the work happened
 * during render the panel had nothing painted yet — it looked like a blank
 * component. Switching tabs "fixed" it only because by then the maths was done.
 *
 * Now the dependency change marks the result stale, the browser gets a frame to
 * paint the previous result, and the new one is computed right after it. The
 * return value is always something renderable: `value` is never null, and
 * `stale` is what the UI uses to show a small "analysing…" chip.
 */

import { useEffect, useRef, useState } from "react";

export interface Analysis<T> {
  value: T;
  /** True while a newer result is pending — show a chip, keep the old content. */
  stale: boolean;
  /** How long the last completed run took, in ms. Useful for budgets. */
  elapsed: number;
}

export function useAnalysis<T>(compute: () => T, deps: unknown[], initial: T): Analysis<T> {
  const [state, setState] = useState<Analysis<T>>({ value: initial, stale: false, elapsed: 0 });
  const computeRef = useRef(compute);
  computeRef.current = compute;

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, stale: true }));

    // A macrotask, not a microtask: this yields after the browser has painted
    // whatever was on screen, so the panel is never blank while we work.
    const handle = window.setTimeout(() => {
      if (cancelled) return;
      const started = performance.now();
      try {
        const value = computeRef.current();
        if (cancelled) return;
        setState({ value, stale: false, elapsed: Math.round(performance.now() - started) });
      } catch (error) {
        // A failed analysis must not take the panel down: keep the last result.
        if (cancelled) return;
        console.error("analysis failed", error);
        setState((prev) => ({ ...prev, stale: false }));
      }
    }, 16);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return state;
}
