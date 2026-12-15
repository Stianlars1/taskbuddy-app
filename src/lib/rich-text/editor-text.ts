import type { DisplayText } from "./display";

// The task's one text field as the panel edits it (Stian: "Ett rik tekst-felt").
// The editor never reads the stored HTML: it starts from what the read view
// shows, which the server has sanitised (display.ts: images out, Quill's lists
// made real lists, links checked), with the old app's plain description, when
// there is one, folded in front of it.

/** The most characters (code points) the API takes in `content`. */
export const maxTextLength = 100_000;

const escapes: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

const escapeText = (text: string) => text.replace(/[&<>"]/g, (c) => escapes[c]);

/**
 * A line of the plain description, as HTML that keeps its spacing. The read
 * view shows it as written (white-space: pre-wrap), while the editor's parser
 * joins white space into one space: so a run of spaces, a space at the start
 * of the line and a tab (four spaces) are made no-break spaces, which it
 * keeps. A single space between words stays a space, for line breaks.
 */
const plainLine = (line: string) =>
  escapeText(line).replace(/[ \t]+/g, (run, at: number) =>
    run === " " && at > 0
      ? run
      : // As the editor saves it: the entity, so the length is the saved one.
        run.replaceAll("\t", "    ").replaceAll(" ", "&nbsp;"),
  );

/**
 * The HTML the editor starts with, or null when the text cannot be edited:
 * one the read view does not show (too long, or too deep), or one whose
 * HTML, the plain description folded in, is longer than the API takes. The plain
 * description comes first, a paragraph for each of its lines. The read view's
 * headings are a level below the panel's own (h4 to h6): the editor's are h1
 * to h3, as the old app wrote them.
 */
export function editorStartOf({
  description,
  text,
}: {
  description: string | null;
  text: DisplayText | null;
}): string | null {
  if (text !== null && text.kind !== "html") return null;
  // A plain description the API would refuse on its own: not even folded.
  if (description !== null && isLongerThanText(description)) return null;
  const plain =
    description === null
      ? ""
      : description
          .split(/\r\n|\r|\n/)
          .map((line) => `<p>${plainLine(line)}</p>`)
          .join("");
  // Sanitised HTML: a heading has no attributes, and a "<" in a text or an
  // address is written as an entity, so only real tags match.
  const rich = (text?.html ?? "")
    .replace(
      /<(\/?)h([4-6])>/g,
      (_, slash: string, level: string) => `<${slash}h${Number(level) - 3}>`,
    )
    // Quill's empty line: an empty paragraph, not one holding a line break.
    .replace(/<p><br \/><\/p>/g, "<p></p>");
  // What a save sends is about this long (the editor mostly adds to it, as
  // a <p> in each list item): over the API's length, no edit that keeps the
  // text could be saved, so it is read only, with its note.
  const start = plain + rich;
  return isLongerThanText(start) ? null : start;
}

/**
 * Whether `html` has a tag an HTML parser reads as an image, by the API's own
 * rule (V2RichText.hasImageTag): `<img` or `<image`, in any ASCII case, then
 * white space, "/", ">" or the end. The API refuses such a text.
 */
export function hasImageTag(html: string): boolean {
  return /<(?:img|image)(?:[\t\n\f\r />]|$)/i.test(html);
}

/** True when `text` has more code points than the API takes. */
export function isLongerThanText(text: string): boolean {
  // Each code point is one or two UTF-16 units: most texts are settled
  // without counting.
  if (text.length <= maxTextLength) return false;
  if (text.length > 2 * maxTextLength) return true;
  let length = 0;
  for (
    let at = 0;
    at < text.length;
    at += text.codePointAt(at)! > 0xffff ? 2 : 1
  ) {
    length += 1;
    if (length > maxTextLength) return true;
  }
  return false;
}

/** Why the API would refuse this `content`, or null when it would take it. */
export function textProblem(
  html: string,
): "textTooLong" | "textInvalid" | null {
  let length = 0;
  for (const char of html) {
    length += 1;
    if (length > maxTextLength) return "textTooLong";
    const code = char.codePointAt(0)!;
    // U+0000, and half of a surrogate pair without its other half.
    if (code === 0 || (code >= 0xd800 && code <= 0xdfff)) return "textInvalid";
  }
  return hasImageTag(html) ? "textInvalid" : null;
}

/**
 * What the text field saves: the editor's HTML, or null when it holds no text
 * (not "<p></p>"): an emptied editor removes the text.
 */
export function contentOf(html: string, plainText: string): string | null {
  return plainText.trim() === "" ? null : html;
}
