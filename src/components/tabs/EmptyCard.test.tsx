// @vitest-environment jsdom
/**
 * Empty folders get their own section on the Arrange tab, so the tests are about
 * what a person can do there: see which folders are husks, remove one, remove
 * all, or open the careful review.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyCard } from "./EmptyCard";
import type { EmptyFolder } from "../../lib/organizer/empty";

afterEach(cleanup);

const empties: EmptyFolder[] = [
  { rel: "old stuff", name: "old stuff", kind: "junk", reason: "nothing inside", depth: 1 },
  { rel: "Projects/2022/abandoned", name: "abandoned", kind: "junk", reason: "nothing inside", depth: 3 },
  { rel: "downloads/tmp2", name: "tmp2", kind: "junk", reason: "nothing inside", depth: 2 },
];

function setup(overrides: Partial<Parameters<typeof EmptyCard>[0]> = {}) {
  const props: Parameters<typeof EmptyCard>[0] = {
    empties,
    busy: false,
    root: "C:\\Work",
    onRemove: vi.fn(),
    onReview: vi.fn(),
    ...overrides,
  };
  render(<EmptyCard {...props} />);
  return props;
}

describe("EmptyCard", () => {
  it("lists the folders that are actually empty, with where they sit", () => {
    setup();
    expect(screen.getByText("old stuff")).toBeTruthy();
    expect(screen.getByText("top level")).toBeTruthy();
    expect(screen.getByText("Projects/2022")).toBeTruthy();
  });

  it("removes a single folder without opening anything", () => {
    const { onRemove } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Remove old stuff/i }));
    expect(onRemove).toHaveBeenCalledWith(["old stuff"]);
  });

  it("removes them all in one action", () => {
    const { onRemove } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Remove all 3/i }));
    expect(onRemove).toHaveBeenCalledWith(["old stuff", "Projects/2022/abandoned", "downloads/tmp2"]);
  });

  it("offers the careful review next to the quick path", () => {
    const { onReview } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Review/i }));
    expect(onReview).toHaveBeenCalled();
  });

  it("says nothing needs doing when nothing is empty", () => {
    setup({ empties: [] });
    expect(screen.getByText(/Nothing to clear/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remove all/i })).toBeNull();
  });

  it("stays quiet until a folder is open", () => {
    const { container } = render(<EmptyCard empties={empties} busy={false} root="" onRemove={vi.fn()} onReview={vi.fn()} />);
    expect(container).toBeTruthy();
    expect(screen.queryByText("Empty folders")).toBeNull();
  });

  it("counts the rest instead of listing a hundred folders", () => {
    const many = Array.from({ length: 10 }, (_, index) => ({
      rel: `junk${index}`,
      name: `junk${index}`,
      kind: "junk" as const,
      reason: "nothing inside",
      depth: 1,
    }));
    const { onReview } = setup({ empties: many, onReview: vi.fn() });
    expect(screen.getByText(/and 4 more/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/and 4 more/i));
    expect(onReview).toHaveBeenCalled();
  });
});
