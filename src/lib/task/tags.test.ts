import { describe, expect, it } from "vitest";

import { maxTags } from "./edit";
import { addTag, tagSuggestions } from "./tags";

describe("addTag", () => {
  it("adds a new name, trimmed, last", () => {
    expect(addTag(["Design"], "  Kunde ", [])).toEqual({
      status: "added",
      tags: ["Design", "Kunde"],
    });
  });

  it("takes the spelling of a known tag that is the same but for case", () => {
    expect(addTag([], "design", ["Design", "Kunde"])).toEqual({
      status: "added",
      tags: ["Design"],
    });
  });

  it("takes the known tag of the very same name before one of another case", () => {
    expect(addTag([], "design", ["Design", "design"])).toEqual({
      status: "added",
      tags: ["design"],
    });
  });

  it("does not add a name the task has, whatever its case", () => {
    expect(addTag(["Design"], "DESIGN", [])).toEqual({ status: "there" });
  });

  it("refuses a name the API would not take", () => {
    expect(addTag([], "   ", [])).toEqual({ status: "invalid" });
    expect(addTag([], "a\tb", [])).toEqual({ status: "invalid" });
    expect(addTag([], "x".repeat(256), [])).toEqual({ status: "invalid" });
    expect(addTag([], "😀".repeat(255), []).status).toBe("added");
  });

  it("stops at the API's limit", () => {
    const full = Array.from({ length: maxTags }, (_, i) => `t${i}`);
    expect(addTag(full, "one more", [])).toEqual({ status: "full" });
  });
});

describe("tagSuggestions", () => {
  const known = ["Design", "Kunde", "Kundemøte", "Økonomi"];

  it("leaves out what the task has, ignoring case", () => {
    expect(tagSuggestions(known, ["design"], "")).toEqual([
      "Kunde",
      "Kundemøte",
      "Økonomi",
    ]);
  });

  it("keeps the names that hold what is typed, ignoring case", () => {
    expect(tagSuggestions(known, [], " kun")).toEqual(["Kunde", "Kundemøte"]);
    expect(tagSuggestions(known, [], "ØKO")).toEqual(["Økonomi"]);
  });
});
