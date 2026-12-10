import "server-only";

import render from "dom-serializer";
import { Parser, parseDocument } from "htmlparser2";
import sanitizeHtml from "sanitize-html";

import { tidy } from "./quill";

// A task's text (`content`) is HTML that a client sent to the API, and the API
// stores what it is sent: it does not check HTML (Stian, 2026-12-10), and the
// old app's rows were never checked. This, on the server, is the only guard
// between that text and the page, and the server's CPU.

/** The longest text shown, in UTF-16 units, once its images are out. The API
 * takes 100 000 code points at most (200 000 units), so every text it takes
 * fits. Every step below is linear in the length, so this bounds the work. */
export const textLimit = 256 * 1024;

/** The longest text read at all: the old app kept pictures in the text, as
 * data: addresses, so its rows can be megabytes. Only the images are looked for
 * in a text above `textLimit`, in one pass. */
export const sourceLimit = 16 * 1024 * 1024;

/** Elements in elements: a real text goes a few levels deep. Parsing slows
 * with the square of the depth, and the steps after it are recursive. */
export const deepestNesting = 100;

export type DisplayText =
  | {
      kind: "html";
      /** Safe to set as the inner HTML of an element. */
      html: string;
      /** True when the text has something to read. */
      hasText: boolean;
      /** The images that were left out: the app shows none (Stian: "Fjern bilder"). */
      removedImages: number;
    }
  /** Not shown: longer than `textLimit`, or nested deeper than `deepestNesting`. */
  | { kind: "tooLong" | "tooDeep"; removedImages: number };

// Tags whose text is dropped with them, not kept as text.
const droppedWithText = [
  "script",
  "style",
  "template",
  "noscript",
  "textarea",
  "select",
  "option",
  "title",
  "head",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
];

/** The addresses a link may have. */
const webAddress = /^(?:https?|mailto):/i;

// What the read view shows. The panel's title is an <h2> and its sections are
// <h3>: the text's headings come below them.
const allowList: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "h4",
    "h5",
    "h6",
    "strong",
    "em",
    "u",
    "s",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "a",
  ],
  allowedAttributes: { a: ["href", "rel", "target"] },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {},
  allowedSchemesAppliedToAttributes: ["href"],
  allowProtocolRelative: false,
  allowedClasses: {},
  allowedStyles: {},
  parseStyleAttributes: false,
  disallowedTagsMode: "discard",
  nonTextTags: droppedWithText,
  transformTags: {
    h1: "h4",
    h2: "h5",
    h3: "h6",
    h4: "h6",
    h5: "h6",
    div: "p",
    b: "strong",
    i: "em",
    strike: "s",
    del: "s",
    // Every link opens in a new tab and tells the page it goes to nothing.
    // Only an address with one of these schemes is kept: sanitize-html checks
    // the scheme only when there is one, so it lets a relative address
    // ("/api/…", "?task=…") through, and such a link would lead into this app.
    a: (_tagName, attribs) => ({
      tagName: "a",
      attribs: {
        ...(attribs.href && webAddress.test(attribs.href.trim())
          ? { href: attribs.href }
          : {}),
        rel: "noopener noreferrer nofollow",
        target: "_blank",
      },
    }),
  },
  // A link with nothing left in it (an image that was taken out) goes too.
  exclusiveFilter: (frame) => frame.tag === "a" && !frame.text.trim(),
};

const textOnly: sanitizeHtml.IOptions = {
  allowedTags: [],
  allowedAttributes: {},
  nonTextTags: droppedWithText,
};

type Scan = { text: string; images: number; tooDeep: boolean };

/**
 * `source` without its <img> tags, and how many there were, from one pass of
 * the parser that `parseDocument` uses: a tag is an image here exactly when it
 * is one there. The pass stops when elements are nested more than `deepest`
 * levels down: htmlparser2 keeps its open elements in an array it adds to at
 * the front, so its time grows with the square of the depth.
 */
function scan(source: string, deepest: number): Scan {
  const cuts: number[] = [];
  // The parser's open elements: it reports each one it adds and each one it
  // closes, also the ones it closes without a closing tag. (An image counts
  // for the moment between the two.)
  let depth = 0;
  let tooDeep = false;
  const parser = new Parser({
    onopentagname() {
      depth += 1;
      if (depth > deepest && !tooDeep) {
        tooDeep = true;
        parser.pause();
      }
    },
    onclosetag() {
      depth -= 1;
    },
    onopentag(name) {
      if (name === "img") cuts.push(parser.startIndex, parser.endIndex);
    },
  });
  parser.write(source);
  if (tooDeep) return { text: source, images: 0, tooDeep };
  parser.end();
  if (cuts.length === 0) return { text: source, images: 0, tooDeep };

  const kept: string[] = [];
  let from = 0;
  for (let i = 0; i < cuts.length; i += 2) {
    kept.push(source.slice(from, cuts[i]));
    from = cuts[i + 1] + 1;
  }
  kept.push(source.slice(from));
  return { text: kept.join(""), images: cuts.length / 2, tooDeep };
}

/**
 * `source` as the panel shows it. The images are taken out and counted, a text
 * that is too long or too deep is not shown, Quill's lists are made real lists,
 * and then the allow-list above is the last step: whatever comes before it,
 * nothing outside the list reaches the page.
 */
export function textForDisplay(source: string): DisplayText {
  if (source.length > sourceLimit) return { kind: "tooLong", removedImages: 0 };
  const { text, images, tooDeep } = scan(source, deepestNesting);
  if (tooDeep) return { kind: "tooDeep", removedImages: 0 };
  if (text.length > textLimit)
    return { kind: "tooLong", removedImages: images };
  // An image is not an open element, so taking it out leaves the nesting as it
  // was; the text is short now, so that is checked, not assumed.
  if (images > 0 && scan(text, deepestNesting).tooDeep) {
    return { kind: "tooDeep", removedImages: images };
  }

  const document = parseDocument(text);
  // Images the pass above did not see (none, as far as is known) go here.
  const missed = tidy(document);

  const html = sanitizeHtml(render(document), allowList);
  const readable = sanitizeHtml(html, textOnly).replace(/&nbsp;|\s/g, "");
  return {
    kind: "html",
    html,
    hasText: readable.length > 0,
    removedImages: images + missed,
  };
}
