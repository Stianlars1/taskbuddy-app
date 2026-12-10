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
 * with the square of the depth, and rendering the parsed text is recursive.
 * (Regrouping Quill's lists can make it up to about nine times deeper.) */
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

/** The addresses a link may have: a web address with its host, or mail.
 * "https:/x" or "https:?x" would be read against this app's own address. (A
 * browser reads "\\" as "/" in a web address.) */
const webAddress = /^(?:https?:[\\/]{2}|mailto:)/i;

/**
 * `href` as the link keeps it, or null for none. Read as a browser reads it
 * (white space and control characters at the ends, U+0000 to U+0020, and tabs
 * and line breaks anywhere are ignored), it must be a web address with its
 * host or a mail address. What is kept is the address written out in full, as
 * the URL parser reads it: nothing in it is read against this app's address.
 */
function linkAddress(href: string | undefined): { href: string } | null {
  if (!href) return null;
  const read = href.replace(
    /^[\u0000-\u0020]+|[\u0000-\u0020]+$|[\t\n\r]/g,
    "",
  );
  if (!webAddress.test(read)) return null;
  try {
    const url = new URL(read);
    return ["http:", "https:", "mailto:"].includes(url.protocol)
      ? { href: url.href }
      : null;
  } catch {
    return null;
  }
}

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
        ...(linkAddress(attribs.href) ?? {}),
        rel: "noopener noreferrer nofollow",
        target: "_blank",
      },
    }),
  },
};

const textOnly: sanitizeHtml.IOptions = {
  allowedTags: [],
  allowedAttributes: {},
  nonTextTags: droppedWithText,
};

type Scan = {
  text: string;
  images: number;
  /** Why the pass stopped before the end, when it did. */
  stopped: "tooLong" | "tooDeep" | null;
};

/**
 * `source` without its <img> tags, and how many there were, from one pass of
 * the parser that `parseDocument` uses: a tag is an image here exactly when it
 * is one there. Each image leaves an empty comment, so the text on either side
 * of it does not run together into a tag.
 *
 * The pass stops when elements are nested more than `deepestNesting` levels
 * down: htmlparser2 keeps its open elements in an array it adds to at the
 * front, so its time grows with the square of the depth. It stops, too, after
 * more parts (tags, attributes and their character references, texts,
 * comments) than a text of `textLimit`
 * characters can have: an old text can be megabytes, but of a few pictures,
 * and the parts are what take the time.
 */
function scan(source: string): Scan {
  const cuts: number[] = [];
  // The parser's open elements: it reports each one it adds and each one it
  // closes, also the ones it closes without a closing tag. (An image counts
  // for the moment between the two.)
  let depth = 0;
  let parts = 0;
  let stopped: Scan["stopped"] = null;
  const stop = (why: NonNullable<Scan["stopped"]>) => {
    stopped ??= why;
    parser.pause();
  };
  const part = () => {
    parts += 1;
    if (parts > textLimit) stop("tooLong");
  };
  const parser = new Parser({
    onopentagname() {
      depth += 1;
      if (depth > deepestNesting) stop("tooDeep");
    },
    onclosetag() {
      depth -= 1;
    },
    onopentag(name) {
      if (name === "img") cuts.push(parser.startIndex, parser.endIndex);
    },
    onattribute: part,
    ontext: part,
    oncomment: part,
    oncdatastart: part,
    onprocessinginstruction: part,
  });
  // Every tag the tokenizer hands the parser is a part, also one the parser
  // then ignores (a closing tag with nothing open to close, a second <form>):
  // each costs it a search of its open elements.
  for (const read of ["onopentagname", "onclosetag"] as const) {
    const next = parser[read].bind(parser);
    parser[read] = (start: number, end: number) => {
      part();
      next(start, end);
    };
  }
  // So is each character reference in an attribute: the parser adds each to
  // the value one at a time.
  const entity = parser.onattribentity.bind(parser);
  parser.onattribentity = (codePoint: number) => {
    part();
    entity(codePoint);
  };
  parser.write(source);
  if (stopped) return { text: source, images: 0, stopped };
  parser.end();
  if (cuts.length === 0) return { text: source, images: 0, stopped };

  const kept: string[] = [];
  let from = 0;
  for (let i = 0; i < cuts.length; i += 2) {
    kept.push(source.slice(from, cuts[i]));
    from = cuts[i + 1] + 1;
  }
  kept.push(source.slice(from));
  return { text: kept.join("<!---->"), images: cuts.length / 2, stopped };
}

/**
 * `source` as the panel shows it. The images are taken out and counted, a text
 * that is too long or too deep is not shown, Quill's lists are made real lists,
 * and then the allow-list above is the last step: whatever comes before it,
 * nothing outside the list reaches the page.
 */
export function textForDisplay(source: string): DisplayText {
  if (source.length > sourceLimit) return { kind: "tooLong", removedImages: 0 };
  const { text, images, stopped } = scan(source);
  if (stopped) return { kind: stopped, removedImages: 0 };
  if (text.length > textLimit)
    return { kind: "tooLong", removedImages: images };
  // An image is not an open element, so taking it out leaves the nesting as it
  // was; the text is short now, so that is checked, not assumed.
  if (images > 0) {
    const again = scan(text).stopped;
    if (again) return { kind: again, removedImages: images };
  }

  const document = parseDocument(text);
  // Images the pass above did not see (none, as far as is known) go here.
  const missed = tidy(document, new Set(droppedWithText));

  const html = sanitizeHtml(render(document), allowList);
  const readable = sanitizeHtml(html, textOnly).replace(/&nbsp;|\s/g, "");
  return {
    kind: "html",
    html,
    hasText: readable.length > 0,
    removedImages: images + missed,
  };
}
