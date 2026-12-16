import { describe, expect, it } from "vitest";

import {
  tagChangeOf,
  tagChangeSchema,
  tagNameProblem,
  tagNameProblemFor,
} from "./change";

describe("tagNameProblem", () => {
  it("takes a trimmed name of 1 to 255 code points", () => {
    expect(tagNameProblem("Design")).toBeNull();
    expect(tagNameProblem("  Design  ")).toBeNull();
    // An emoji is one code point, two UTF-16 units.
    expect(tagNameProblem("😀".repeat(255))).toBeNull();
    expect(tagNameProblem("x".repeat(255))).toBeNull();
  });

  it("says what is wrong", () => {
    expect(tagNameProblem("")).toBe("blank");
    expect(tagNameProblem("   ")).toBe("blank");
    expect(tagNameProblem("x".repeat(256))).toBe("long");
    expect(tagNameProblem("😀".repeat(256))).toBe("long");
    expect(tagNameProblem("a\tb")).toBe("invalid");
    expect(tagNameProblem("a b")).toBe("invalid");
    expect(tagNameProblem("a\ud800b")).toBe("invalid");
  });
});

describe("tagNameProblemFor", () => {
  it("does not judge a name the user did not touch", () => {
    const old = { name: "a\tb" };
    expect(tagNameProblemFor(old, "a\tb")).toBeNull();
    expect(tagNameProblemFor({ name: "x".repeat(300) }, "x".repeat(300))).toBe(
      null,
    );
    // A changed one is.
    expect(tagNameProblemFor(old, "a\tbc")).toBe("invalid");
    expect(tagNameProblemFor(old, " ")).toBe("blank");
  });
});

describe("tagChangeOf", () => {
  // Teal of its own; and one with none, shown in its name's colour.
  const tag = { id: 3, name: "Design", tone: "teal", color: "teal" } as const;
  const plain = { id: 4, name: "Bug", tone: "pink", color: null } as const;

  it("is null when nothing changed", () => {
    expect(tagChangeOf(tag, { name: "Design", tone: "teal" })).toBeNull();
    expect(tagChangeOf(tag, { name: " Design ", tone: "teal" })).toBeNull();
    expect(tagChangeOf(plain, { name: "Bug", tone: "pink" })).toBeNull();
  });

  it("holds only what changed", () => {
    expect(tagChangeOf(tag, { name: "Design work", tone: "teal" })).toEqual({
      tagId: 3,
      name: "Design work",
    });
    expect(tagChangeOf(tag, { name: "Design", tone: "red" })).toEqual({
      tagId: 3,
      color: "red",
    });
    expect(tagChangeOf(tag, { name: "Web ", tone: "red" })).toEqual({
      tagId: 3,
      name: "Web",
      color: "red",
    });
  });

  it("keeps the colour the user saw when a tag with none of its own is renamed", () => {
    // Without it the API keeps none, and the tag takes the new name's colour.
    expect(tagChangeOf(plain, { name: "Defect", tone: "pink" })).toEqual({
      tagId: 4,
      name: "Defect",
      color: "pink",
    });
    expect(tagChangeOf(plain, { name: "Bug", tone: "green" })).toEqual({
      tagId: 4,
      color: "green",
    });
  });

  it("does not send a name the user did not touch", () => {
    // JavaScript's trim takes a no-break space; the API's does not.
    const legacy = {
      id: 5,
      name: "Old\u00a0",
      tone: "grey",
      color: null,
    } as const;
    expect(tagChangeOf(legacy, { name: "Old\u00a0", tone: "green" })).toEqual({
      tagId: 5,
      color: "green",
    });
  });

  it("counts a change of case as a rename", () => {
    expect(tagChangeOf(tag, { name: "design", tone: "teal" })).toEqual({
      tagId: 3,
      name: "design",
    });
  });
});

describe("tagChangeSchema", () => {
  it("takes a name, a colour or both, and nothing else", () => {
    expect(tagChangeSchema.safeParse({ tagId: 1, name: "A" }).success).toBe(
      true,
    );
    expect(tagChangeSchema.safeParse({ tagId: 1, color: "grey" }).success).toBe(
      true,
    );
    expect(tagChangeSchema.safeParse({ tagId: 1 }).success).toBe(false);
    expect(
      tagChangeSchema.safeParse({ tagId: 1, color: "pink2" }).success,
    ).toBe(false);
    expect(
      tagChangeSchema.safeParse({ tagId: 1, name: "A", extra: 1 }).success,
    ).toBe(false);
  });
});
