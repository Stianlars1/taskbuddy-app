import { describe, expect, it } from "vitest";

import { textForDisplay, textLimit } from "./display";

// The API stores what it is sent, and rows from the old app were never checked,
// so this is the only guard between a task's text and the server's CPU. Each
// input below is built to make one step of the work as slow as it can be.

/** `unit` repeated until the text is `length` long, at most. */
function filled(unit: string, length: number, before = "", after = "") {
  const count = Math.floor(
    (length - before.length - after.length) / unit.length,
  );
  return before + unit.repeat(count) + after;
}

const ui = '<span class="ql-ui" contenteditable="false"></span>';
const indents = Array.from(
  { length: 9 },
  (_, level) => `<li data-list="bullet" class="ql-indent-${level}">${ui}a</li>`,
).join("");

const staircase = `<ol>${Array.from(
  { length: 9 },
  (_, level) => `<li data-list="bullet" class="ql-indent-${level}">a`,
).join("")}`;

// Well under a second on a slow machine; each case takes milliseconds today.
const budget = 1000;

function timed(source: string) {
  const start = performance.now();
  const result = textForDisplay(source);
  return { result, ms: performance.now() - start };
}

describe("textForDisplay: texts at the limit take little time", () => {
  it.each<[string, string]>([
    ["images", filled("<img src=x>", textLimit)],
    ["Quill's markers", filled(ui, textLimit)],
    [
      "one Quill list with other things in it",
      filled(
        "<p>x</p>",
        textLimit,
        `<ol><li data-list="bullet">a</li>`,
        "</ol>",
      ),
    ],
    ["items at every indent", filled(indents, textLimit, "<ol>", "</ol>")],
    [
      "many Quill lists",
      filled(`<ol><li data-list="bullet">${ui}a</li></ol>`, textLimit),
    ],
    ["bold in bold", filled("<b>", textLimit)],
    ["lists in lists", filled("<ul><li>", textLimit)],
    ["blocks in blocks", filled("<div>", textLimit)],
    [
      "Quill lists in Quill lists",
      filled(`<ol><li data-list="bullet">`, textLimit),
    ],
    ["links in links", filled('<a href="https://e.x/">', textLimit)],
    ["many attributes", filled(" a=1", textLimit, "<p", ">x</p>")],
    [
      "many different attributes",
      `<p${Array.from({ length: 30_000 }, (_, i) => ` a${i}=1`).join("")}>x</p>`,
    ],
    ["plain text", filled("tekst ", textLimit)],
  ])("%s", (_name, source) => {
    expect(source.length).toBeLessThanOrEqual(textLimit);
    expect(timed(source).ms).toBeLessThan(budget);
  });

  it("shows Quill lists nested as deep as a text may go, made deeper", () => {
    // Each run of items climbs eight levels, and the next run is inside its
    // last item: the regrouped lists go far deeper than the text did, and the
    // steps after the regrouping are recursive.
    const { result, ms } = timed(`${staircase.repeat(49)}x`);
    expect(ms).toBeLessThan(budget);
    expect(result.kind).toBe("html");
    if (result.kind === "html") {
      expect(result.html.match(/<ul>/g)).toHaveLength(49 * 9);
    }
  });

  it("takes images out of an old text far above the limit, in little time", () => {
    // The old app kept pictures in the text itself, as data: addresses.
    const picture = `<img src="data:image/png;base64,${"A".repeat(1_000_000)}">`;
    const source = `<p>Før</p>${picture.repeat(6)}${filled("<img src=x>", 2_000_000)}<p>Etter</p>`;
    const { result, ms } = timed(source);
    expect(ms).toBeLessThan(budget);
    expect(result).toEqual({
      kind: "html",
      html: "<p>Før</p><p>Etter</p>",
      hasText: true,
      removedImages: 6 + Math.floor(2_000_000 / 11),
    });
  });
});

describe("textForDisplay: texts above the limit are not shown", () => {
  it("shows a text that ends at the limit", () => {
    const source = filled("a", textLimit, "<p>", "</p>");
    expect(source.length).toBe(textLimit);
    expect(textForDisplay(source).kind).toBe("html");
  });

  it("does not show a text one character longer", () => {
    expect(textForDisplay(filled("a", textLimit + 1, "<p>", "</p>"))).toEqual({
      kind: "tooLong",
      removedImages: 0,
    });
  });

  it("counts the length once the images are out", () => {
    const text = filled("a", textLimit - 7, "<p>", "</p>");
    expect(
      textForDisplay(`${text}<img src="${"A".repeat(textLimit)}">`),
    ).toEqual(expect.objectContaining({ kind: "html", removedImages: 1 }));
  });

  it("does not take apart a text far above any old one", () => {
    const { result, ms } = timed(filled("<img src=x>", 40_000_000));
    expect(result).toEqual({ kind: "tooLong", removedImages: 0 });
    expect(ms).toBeLessThan(budget);
  });

  it.each([
    ["bold in bold", "<b>"],
    ["lists in lists", "<ul><li>"],
    ["blocks in blocks", "<div>"],
  ])("does not show %s nested deeper than any real text", (_name, unit) => {
    expect(textForDisplay(`${unit.repeat(5000)}x`)).toEqual({
      kind: "tooDeep",
      removedImages: 0,
    });
  });

  it("shows text nested as deep as a real text goes", () => {
    expect(textForDisplay(`${"<ul><li>".repeat(20)}x`)).toEqual(
      expect.objectContaining({ kind: "html", hasText: true }),
    );
  });
});
