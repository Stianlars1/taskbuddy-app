import { describe, expect, it } from "vitest";

import { tagChangeOf, tagChangeSchema, tagNameProblem } from "./change";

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

describe("tagChangeOf", () => {
  const tag = { id: 3, name: "Design", tone: "teal" as const };

  it("is null when nothing changed", () => {
    expect(tagChangeOf(tag, { name: "Design", tone: "teal" })).toBeNull();
    expect(tagChangeOf(tag, { name: " Design ", tone: "teal" })).toBeNull();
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
