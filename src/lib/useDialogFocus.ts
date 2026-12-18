/**
 * Keyboard behaviour every dialog owes the person using it.
 *
 * The dialogs already closed on Escape, but Tab still wandered out of the sheet
 * into the page behind it, and closing one dropped focus at the top of the
 * document — so a keyboard user lost their place in the app. This hook fixes
 * both: focus moves into the dialog when it opens, Tab and Shift+Tab cycle
 * inside it, and focus returns to whatever was focused before.
 */

import { useEffect, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function useDialogFocus(
  open: boolean,
  container: RefObject<HTMLElement | null>,
  options: { initial?: RefObject<HTMLElement | null>; onClose?: () => void } = {},
): void {
  const { initial, onClose } = options;

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;

    const focusables = (): HTMLElement[] => {
      const scope = container.current;
      if (!scope) return [];
      return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (element) => element.offsetParent !== null || element === document.activeElement,
      );
    };

    const target = initial?.current ?? focusables()[0] ?? container.current;
    target?.focus();

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose?.();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || !active || !container.current?.contains(active))) {
        event.preventDefault();
        last.focus();
      }
    };

    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      // Returning focus is the difference between "a dialog opened" and "the app
      // jumped somewhere else".
      before?.focus?.();
    };
  }, [container, initial, onClose, open]);
}
