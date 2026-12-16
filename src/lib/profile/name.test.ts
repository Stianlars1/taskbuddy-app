import { describe, expect, it } from "vitest";

import { changedNames, checkName, checkNames } from "./name";

describe("a name", () => {
  it.each([
    ["Kari", undefined],
    ["  Kari  ", undefined],
    ["Ågot Ødegård-Æsir", undefined],
    ["", "required"],
    ["   ", "required"],
    ["a".repeat(100), undefined],
    ["a".repeat(101), "tooLong"],
    // Counted in code points, as the API counts: 100 emoji are 100.
    ["😀".repeat(100), undefined],
    ["😀".repeat(101), "tooLong"],
    // Trimmed before it is counted.
    [` ${"a".repeat(100)} `, undefined],
    ["Kari\tNordmann", "oneLine"],
    ["Kari\nNordmann", "oneLine"],
    // Checked before trimming, as the API does.
    ["Kari\n", "oneLine"],
    ["Kari ", "oneLine"],
    ["Kari\u0085", "oneLine"],
    ["Kari\ud800", "oneLine"],
    ["\udc00Kari", "oneLine"],
  ])("%j is %s", (value, error) => {
    expect(checkName(value)).toBe(error);
  });

  it("is checked field by field", () => {
    expect(checkNames({ firstName: "", lastName: "a\tb" })).toEqual({
      firstName: "required",
      lastName: "oneLine",
    });
    expect(checkNames({ firstName: "Kari", lastName: "N" })).toEqual({});
  });
});

describe("what is sent", () => {
  const saved = { firstName: "Kari", lastName: "Nordmann" };

  it("is only the names that changed, trimmed", () => {
    expect(
      changedNames(saved, { firstName: " Kari ", lastName: "Lie " }),
    ).toEqual({ lastName: "Lie" });
    expect(changedNames(saved, { firstName: "Ola", lastName: "Lie" })).toEqual({
      firstName: "Ola",
      lastName: "Lie",
    });
  });

  it("is nothing when nothing changed", () => {
    expect(
      changedNames(saved, { firstName: "Kari ", lastName: "Nordmann" }),
    ).toEqual({});
  });
});
