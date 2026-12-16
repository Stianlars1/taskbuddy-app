import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { tagTones } from "@/lib/board/columns";

import { tagDot } from "./board-card";

// A tag's dot (the filter, the tag field, Settings › Tags) must stand out
// from what it sits on: at least 3:1 (WCAG 1.4.11, non-text contrast), for
// every tone, in both themes. Measured on the colours in globals.css.

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

/** The custom properties of the first block with this selector. */
function tokens(selector: string): Map<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No ${selector} block.`);
  const block = css.slice(start, css.indexOf("}", start));
  return new Map(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map(
      ([, name, value]) => [name, value.toLowerCase()],
    ),
  );
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The token a dot's class paints with: `bg-tg-blue-foreground` -> tg-blue-fg. */
function dotToken(className: string): string {
  const match = /^bg-tg-(\w+)-foreground$/.exec(className);
  if (!match) throw new Error(`A dot paints with ${className}.`);
  return `tg-${match[1]}-fg`;
}

describe("a tag's dot", () => {
  const light = tokens(":root");
  const dark = new Map([...light, ...tokens(".dark")]);

  it("paints with its own tone's text colour", () => {
    for (const tone of tagTones) {
      expect(dotToken(tagDot[tone])).toBe(`tg-${tone}-fg`);
    }
  });

  it.each([
    ["light", light],
    ["dark", dark],
  ])("stands out 3:1 from the card and the menu, %s", (_, theme) => {
    const grounds = ["card", "surface"].map((name) => theme.get(name)!);
    for (const tone of tagTones) {
      const dot = theme.get(dotToken(tagDot[tone]));
      expect(dot, tone).toBeDefined();
      for (const ground of grounds) {
        expect(
          contrast(dot!, ground),
          `${tone} on ${ground}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
