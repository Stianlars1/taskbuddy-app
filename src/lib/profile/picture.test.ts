import { describe, expect, it } from "vitest";

import {
  afterEncoding,
  apiMaxPictureBytes,
  maxPictureBytes,
  planPicture,
  sniffPicture,
} from "./picture";

const bytes = (...values: number[]) => new Uint8Array(values);

describe("the type", () => {
  it.each([
    [bytes(0xff, 0xd8, 0xff, 0xe0), "jpeg"],
    [bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0), "png"],
    [bytes(0x47, 0x49, 0x46, 0x38), null],
    // An HTML file, or a PNG cut short: neither.
    [new TextEncoder().encode("<svg></svg>"), null],
    [bytes(0x89, 0x50, 0x4e, 0x47), null],
    [bytes(0xff, 0xd8), null],
    [bytes(), null],
  ])("of %o is %s", (value, type) => {
    expect(sniffPicture(value)).toBe(type);
  });
});

describe("the plan", () => {
  const small = { width: 800, height: 600 };

  it("stays below what the API and Vercel take", () => {
    expect(maxPictureBytes).toBeLessThan(apiMaxPictureBytes);
    expect(maxPictureBytes).toBeLessThan(4_500_000);
  });

  it("refuses what is neither JPEG nor PNG, without looking further", () => {
    expect(planPicture({ type: null, bytes: 10, size: small })).toEqual({
      kind: "refuse",
      reason: "notJpegOrPng",
    });
  });

  it("sends a small picture as it is", () => {
    expect(
      planPicture({
        type: "jpeg",
        bytes: maxPictureBytes,
        size: { width: 2048, height: 10 },
      }),
    ).toEqual({ kind: "send" });
  });

  it("makes a large photo 2048 on its longest side, in its own type", () => {
    expect(
      planPicture({
        type: "jpeg",
        bytes: 9_000_000,
        size: { width: 3000, height: 4000 },
      }),
    ).toEqual({ kind: "scale", width: 1536, height: 2048, type: "jpeg" });
    expect(
      planPicture({
        type: "png",
        bytes: 100,
        size: { width: 4096, height: 1 },
      }),
    ).toEqual({ kind: "scale", width: 2048, height: 1, type: "png" });
  });

  it("encodes a small picture of too many bytes again at its size", () => {
    expect(
      planPicture({ type: "png", bytes: maxPictureBytes + 1, size: small }),
    ).toEqual({ kind: "scale", width: 800, height: 600, type: "png" });
  });

  it("lets the API judge what the browser cannot read, if it can be sent", () => {
    expect(planPicture({ type: "jpeg", bytes: 1000, size: null })).toEqual({
      kind: "send",
    });
    expect(
      planPicture({ type: "jpeg", bytes: maxPictureBytes + 1, size: null }),
    ).toEqual({ kind: "refuse", reason: "tooLarge" });
  });
});

describe("after encoding", () => {
  it("sends what fits, tries a PNG again as JPEG, refuses a JPEG", () => {
    expect(afterEncoding("png", maxPictureBytes)).toBe("send");
    expect(afterEncoding("png", maxPictureBytes + 1)).toBe("asJpeg");
    expect(afterEncoding("jpeg", maxPictureBytes + 1)).toBe("tooLarge");
  });
});
