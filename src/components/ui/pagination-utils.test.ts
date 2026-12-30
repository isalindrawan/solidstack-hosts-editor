import { describe, expect, it } from "vitest";
import { getPaginationItems } from "./pagination-utils";

describe("getPaginationItems", () => {
  it("returns single page when totalPages <= 1", () => {
    expect(getPaginationItems(0, 1)).toEqual([0]);
  });

  it("returns all pages without ellipsis when totalPages <= 7", () => {
    expect(getPaginationItems(2, 5)).toEqual([0, 1, 2, 3, 4]);
  });

  it("returns trailing ellipsis when near start of many pages", () => {
    expect(getPaginationItems(0, 12)).toEqual([0, 1, 2, "ellipsis", 11]);
  });

  it("returns leading and trailing ellipsis when in middle of many pages", () => {
    expect(getPaginationItems(5, 12)).toEqual([
      0,
      "ellipsis",
      4,
      5,
      6,
      "ellipsis",
      11,
    ]);
  });

  it("returns leading ellipsis when near end of many pages", () => {
    expect(getPaginationItems(11, 12)).toEqual([0, "ellipsis", 9, 10, 11]);
  });
});
