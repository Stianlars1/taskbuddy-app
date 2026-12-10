import { describe, expect, it } from "vitest";

import { attachmentSchema } from "./schema";

describe("attachmentSchema", () => {
  const file = { id: 1, fileName: "a.pdf", mimeType: "application/pdf" };

  it.each([
    [214_000, 214_000],
    [0, 0],
    [null, null],
    // An old row: the file is still shown, without a size.
    [-1, null],
  ])("reads the size %j as %j", (size, expected) => {
    expect(attachmentSchema.parse({ ...file, size }).size).toBe(expected);
  });

  it("refuses a size that is not a whole number", () => {
    expect(attachmentSchema.safeParse({ ...file, size: 1.5 }).success).toBe(
      false,
    );
  });
});
