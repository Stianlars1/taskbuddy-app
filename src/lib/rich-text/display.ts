import "server-only";

import render from "dom-serializer";
import { DomUtils, parseDocument } from "htmlparser2";
import sanitizeHtml from "sanitize-html";

import { normaliseQuill } from "./quill";

// A task's text (`content`) is HTML that a client sent to the API, and the API
// stores what it is sent. It is shown only after it has been through this, on
// the server.

export type DisplayText = {
  /** Safe to set as the inner HTML of an element. */
  html: string;
  /** True when the text has something to read. */
  hasText: boolean;
  /** The images that were left out: the app shows none (Stian: "Fjern bilder"). */
  removedImages: number;
};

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
    a: (_tagName, attribs) => ({
      tagName: "a",
      attribs: {
        ...(attribs.href ? { href: attribs.href } : {}),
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

/**
 * `source` as the panel shows it. Quill's lists are made real lists, the images
 * are taken out and counted, and then the allow-list above is the last step:
 * whatever comes before it, nothing outside the list reaches the page.
 */
export function textForDisplay(source: string): DisplayText {
  const document = parseDocument(source);
  const images = DomUtils.findAll(
    (element) => element.name === "img",
    document.children,
  );
  for (const image of images) DomUtils.removeElement(image);
  normaliseQuill(document);

  const html = sanitizeHtml(render(document), allowList);
  const text = sanitizeHtml(html, textOnly).replace(/&nbsp;|\s/g, "");
  return { html, hasText: text.length > 0, removedImages: images.length };
}
