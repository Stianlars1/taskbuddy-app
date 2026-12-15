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
 * The HTML the editor starts with, or null when the text cannot be edited:
 * one the read view does not show (too long, or too deep). The plain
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
  const plain =
    description === null
      ? ""
      : description
          .split(/\r\n|\r|\n/)
          .map((line) => `<p>${escapeText(line)}</p>`)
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
  return plain + rich;
}

/**
 * Whether `html` has a tag an HTML parser reads as an image, by the API's own
 * rule (V2RichText.hasImageTag): `<img` or `<image`, in any ASCII case, then
 * white space, "/", ">" or the end. The API refuses such a text.
 */
export function hasImageTag(html: string): boolean {
  return /<(?:img|image)(?:[\t\n\f\r />]|$)/i.test(html);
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
