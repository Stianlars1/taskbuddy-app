import { describe, expect, it } from "vitest";

import {
  boardFor,
  boardInPath,
  queryOf,
  statusCodeOf,
  titleParts,
} from "./query";

describe("queryOf", () => {
  it("trims, and gives nothing for an empty or white-space query", () => {
    expect(queryOf("  fors ")).toBe("fors");
    expect(queryOf("")).toBeNull();
    expect(queryOf("   ")).toBeNull();
  });

  it("counts code points, as the API does: 100 emoji are 100", () => {
    expect(queryOf("😀".repeat(100))).toBe("😀".repeat(100));
    expect(queryOf("a".repeat(101))).toBeNull();
  });

  it("refuses what a line cannot hold", () => {
    expect(queryOf("a\tb")).toBeNull();
    expect(queryOf("a\u0085b")).toBeNull();
    expect(queryOf("a b")).toBeNull();
    expect(queryOf("a\ud800b")).toBeNull();
  });

  it("keeps the characters a pattern would read: the API escapes them", () => {
    expect(queryOf("50%_\\")).toBe("50%_\\");
  });
});

describe("boardFor", () => {
  it("is the board the user is on when the task is on it", () => {
    expect(boardFor([3, 9, 12], 9)).toBe(9);
  });

  it("is the lowest board otherwise", () => {
    expect(boardFor([12, 3, 9], 40)).toBe(3);
    expect(boardFor([12, 3, 9], null)).toBe(3);
  });

  it("is none for a task on no board", () => {
    expect(boardFor([], 4)).toBeNull();
  });
});

describe("boardInPath", () => {
  it("reads the board of a board's page", () => {
    expect(boardInPath("/boards/12")).toBe(12);
    expect(boardInPath("/boards/12/")).toBe(12);
  });

  it("is null elsewhere, and for what cannot be an id", () => {
    expect(boardInPath("/")).toBeNull();
    expect(boardInPath("/boards/0")).toBeNull();
    expect(boardInPath("/boards/abc")).toBeNull();
    expect(boardInPath("/boards/99999999999999999")).toBeNull();
  });
});

describe("titleParts", () => {
  it("marks every place the query is, ignoring case", () => {
    expect(titleParts("Fors og forside", "fors")).toEqual([
      { text: "Fors", match: true },
      { text: " og ", match: false },
      { text: "fors", match: true },
      { text: "ide", match: false },
    ]);
  });

  it("marks nothing when the title does not hold it (found by a tag)", () => {
    expect(titleParts("Insurance", "door")).toEqual([
      { text: "Insurance", match: false },
    ]);
  });

  it("marks nothing when lower case changes the length", () => {
    // "İ" becomes two code units in lower case: the places would not line up.
    expect(titleParts("İstanbul trip", "trip")).toEqual([
      { text: "İstanbul trip", match: false },
    ]);
  });
});

describe("statusCodeOf", () => {
  it("knows the API's fixed status ids", () => {
    expect(statusCodeOf(7)).toBe("CREATED");
    expect(statusCodeOf(2)).toBe("IN_PROGRESS");
    expect(statusCodeOf(3)).toBe("COMPLETED");
  });

  it("is null for none, or one it does not know", () => {
    expect(statusCodeOf(null)).toBeNull();
    expect(statusCodeOf(8)).toBeNull();
  });
});
