import { Editor, type JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import { textForDisplay } from "./display";
import { textExtensions } from "./editor-schema";
import {
  contentOf,
  editorStartOf,
  hasImageTag,
  isLongerThanText,
  maxTextLength,
  textProblem,
} from "./editor-text";

// The survey's quillToTiptap: what the old app's editor (Quill 2) stored, as
// the panel's editor gets it. Each case goes the whole way: the stored HTML,
// the server's sanitiser (display.ts), the editor's start, and the document
// the editor makes of it.

const ui = '<span class="ql-ui" contenteditable="false"></span>';
const editors: Editor[] = [];
afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
  vi.unstubAllGlobals();
});

function editorOf(start: string): Editor {
  const editor = new Editor({ extensions: textExtensions(), content: start });
  editors.push(editor);
  return editor;
}

/** The stored text, as the editor holds it. */
function quillToTiptap(stored: string, description: string | null = null) {
  const start = editorStartOf({
    description,
    text: textForDisplay(stored),
  });
  if (start === null) throw new Error("Not editable");
  return editorOf(start);
}

const p = (...content: JSONContent[]): JSONContent => ({
  type: "paragraph",
  ...(content.length ? { content } : {}),
});
const text = (value: string, marks?: JSONContent["marks"]): JSONContent => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const item = (...content: JSONContent[]): JSONContent => ({
  type: "listItem",
  content,
});

describe("quillToTiptap: what Quill 2 wrote, in the editor", () => {
  it("reads a bullet list as a bullet list, not a numbered one", () => {
    const editor = quillToTiptap(
      `<ol><li data-list="bullet">${ui}Høyst 20 sekunder</li><li data-list="bullet">${ui}Stillbilde</li></ol>`,
    );
    expect(editor.getJSON().content).toEqual([
      {
        type: "bulletList",
        content: [
          item(p(text("Høyst 20 sekunder"))),
          item(p(text("Stillbilde"))),
        ],
      },
    ]);
  });

  it("keeps a numbered list numbered, and splits mixed runs", () => {
    const editor = quillToTiptap(
      `<ol><li data-list="ordered">${ui}En</li><li data-list="bullet">${ui}Punkt</li><li data-list="ordered">${ui}To</li></ol>`,
    );
    expect(editor.getJSON().content?.map(({ type }) => type)).toEqual([
      "orderedList",
      "bulletList",
      "orderedList",
    ]);
    expect(editor.getHTML()).not.toContain("ql-");
  });

  it("nests the items Quill indents with a class", () => {
    const editor = quillToTiptap(
      `<ol><li data-list="bullet">${ui}Topp</li><li data-list="bullet" class="ql-indent-1">${ui}Under</li><li data-list="ordered" class="ql-indent-2">${ui}Dypest</li></ol>`,
    );
    expect(editor.getJSON().content).toEqual([
      {
        type: "bulletList",
        content: [
          item(p(text("Topp")), {
            type: "bulletList",
            content: [
              item(p(text("Under")), {
                type: "orderedList",
                attrs: { start: 1, type: null },
                content: [item(p(text("Dypest")))],
              }),
            ],
          }),
        ],
      },
    ]);
  });

  it("keeps Quill's headings at the levels Quill wrote, the deeper ones as h3", () => {
    const editor = quillToTiptap(
      "<h1>En</h1><h2>To</h2><h3>Tre</h3><h5>Fem</h5><p>Tekst</p>",
    );
    expect(editor.getHTML()).toBe(
      "<h1>En</h1><h2>To</h2><h3>Tre</h3><h3>Fem</h3><p>Tekst</p>",
    );
  });

  it("keeps Quill's empty lines as empty paragraphs", () => {
    const editor = quillToTiptap("<p>En</p><p><br></p><p>To</p>");
    expect(editor.getJSON().content).toEqual([
      p(text("En")),
      p(),
      p(text("To")),
    ]);
  });

  it("keeps the marks the read view shows", () => {
    const editor = quillToTiptap(
      "<p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s></p>",
    );
    expect(editor.getHTML()).toBe(
      "<p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s></p>",
    );
  });

  it("keeps links to web and mail addresses, and only those", () => {
    const editor = quillToTiptap(
      '<p><a href="https://example.com/a?b=1" rel="noopener noreferrer" target="_blank">web</a> <a href="http://example.com">http</a> <a href="mailto:a@example.com">mail</a> <a href="javascript:alert(1)">js</a> <a href="/api/x">relative</a> <a href="data:text/html,x">data</a></p>',
    );
    const links = editor
      .getJSON()
      .content![0].content!.flatMap(({ marks }) => marks ?? [])
      .map(({ attrs }) => attrs?.href);
    expect(links).toEqual([
      "https://example.com/a?b=1",
      "http://example.com/",
      "mailto:a@example.com",
    ]);
    expect(editor.getHTML()).not.toMatch(/javascript:|\/api\/x|data:/);
  });

  it("takes the pictures out of the text, and the rest stays", () => {
    const picture = `data:image/png;base64,${"iVBORw0KGgo".repeat(2000)}`;
    const editor = quillToTiptap(
      `<p>Før<img src="${picture}">etter</p><p><img src="${picture}"></p>`,
    );
    expect(hasImageTag(editor.getHTML())).toBe(false);
    expect(editor.getHTML()).not.toContain("data:");
    expect(editor.getText()).toContain("Føretter");
  });

  it("never holds markup that could run", () => {
    const editor = quillToTiptap(
      '<p onclick="x()">a<script>alert(1)</script><iframe src="https://e.com"></iframe><svg><image href="x"/></svg></p>',
    );
    expect(editor.getHTML()).toBe("<p>a</p>");
  });
});

describe("editorStartOf", () => {
  it("folds the plain description in front, a paragraph a line, as text", () => {
    const editor = quillToTiptap(
      "<p>Rik</p>",
      "Linje 1\n\n<b>ikke fet</b> & mer",
    );
    expect(editor.getJSON().content).toEqual([
      p(text("Linje 1")),
      p(),
      p(text("<b>ikke fet</b> & mer")),
      p(text("Rik")),
    ]);
  });

  it("keeps the plain description's indents, tabs and runs of spaces", () => {
    const editor = quillToTiptap(
      "",
      "Steps:\n    1. indent\tTab\na   b\none two",
    );
    const nbsp = "\u00a0";
    expect(editor.getJSON().content).toEqual([
      p(text("Steps:")),
      p(text(`${nbsp.repeat(4)}1. indent${nbsp.repeat(4)}Tab`)),
      p(text(`a${nbsp.repeat(3)}b`)),
      // One space between words stays a space, so the line can wrap there.
      p(text("one two")),
    ]);
  });

  it("counts code points, not UTF-16 units", () => {
    const fits = "😀".repeat(maxTextLength);
    expect(isLongerThanText(fits)).toBe(false);
    expect(isLongerThanText(`${fits}x`)).toBe(true);
  });

  it("gives no start when the text it would save is longer than the API takes", () => {
    // The start is what is saved: "<p>" and "</p>" around the line.
    const fits = "😀".repeat(maxTextLength - 7);
    expect(editorStartOf({ description: fits, text: null })).not.toBeNull();
    expect(editorStartOf({ description: `${fits}x`, text: null })).toBeNull();
    // Short to type, long to save: a tab is four no-break spaces (&nbsp;),
    // a line is a paragraph, a "<" is "&lt;".
    expect(
      editorStartOf({ description: "\tx\n".repeat(30_000), text: null }),
    ).toBeNull();
    expect(
      editorStartOf({ description: "x\n".repeat(20_000), text: null }),
    ).toBeNull();
    expect(
      editorStartOf({ description: "<".repeat(30_000), text: null }),
    ).toBeNull();
    // The plain description and the text together.
    const half = "x".repeat(maxTextLength / 2);
    expect(
      editorStartOf({
        description: half,
        text: {
          kind: "html",
          html: `<p>${half}</p>`,
          hasText: true,
          removedImages: 0,
        },
      }),
    ).toBeNull();
  });

  it("starts empty when there is no text", () => {
    expect(editorStartOf({ description: null, text: null })).toBe("");
  });

  it("gives no start for a text the read view does not show", () => {
    expect(
      editorStartOf({
        description: "x",
        text: { kind: "tooLong", removedImages: 0 },
      }),
    ).toBeNull();
    expect(
      editorStartOf({
        description: null,
        text: { kind: "tooDeep", removedImages: 0 },
      }),
    ).toBeNull();
  });
});

describe("the editor's own link guard", () => {
  // Not through the sanitiser: what a paste or the link popover gives the
  // editor straight.
  it("refuses an address that is not web or mail when a link is set", () => {
    const editor = editorOf("<p>Docs</p>");
    editor.commands.selectAll();
    expect(editor.commands.setLink({ href: "javascript:alert(1)" })).toBe(
      false,
    );
    expect(editor.commands.setLink({ href: " javascript:x" })).toBe(false);
    expect(editor.getHTML()).toBe("<p>Docs</p>");
  });

  it("reads no link from HTML with an address it refuses", () => {
    const editor = editorOf(
      '<p><a href=" javascript:x">a</a> <a href="data:text/html,x">b</a> <a href="/api/x">c</a></p>',
    );
    expect(editor.getHTML()).toBe("<p>a b c</p>");
  });

  it("keeps a pasted link's address, and none of its other attributes", () => {
    // jsdom has no ClipboardEvent; ProseMirror's paste only names it.
    vi.stubGlobal(
      "ClipboardEvent",
      class extends Event {
        clipboardData = null;
      },
    );
    const editor = editorOf("<p></p>");
    editor.view.pasteHTML(
      '<a href="https://x.com/" title="Hi" class="fixed inset-0" rel="opener" target="_self" style="color:red">x</a>',
    );
    const link = new DOMParser()
      .parseFromString(editor.getHTML(), "text/html")
      .querySelector("a")!;
    expect(
      Object.fromEntries(
        [...link.attributes].map(({ name, value }) => [name, value]),
      ),
    ).toEqual({
      href: "https://x.com/",
      rel: "noopener noreferrer nofollow",
      target: "_blank",
    });
    expect(editor.getJSON().content![0].content![0].marks).toEqual([
      {
        type: "link",
        attrs: {
          href: "https://x.com/",
          rel: "noopener noreferrer nofollow",
          target: "_blank",
          class: null,
          title: null,
        },
      },
    ]);
  });
});

describe("contentOf", () => {
  it("is null for an editor without text, not <p></p>", () => {
    for (const start of [
      "",
      "<p></p>",
      "<p> </p><p></p>",
      "<ul><li></li></ul>",
    ]) {
      const editor = editorOf(start);
      expect(contentOf(editor.getHTML(), editor.getText())).toBeNull();
    }
  });

  it("is the editor's HTML when there is text", () => {
    const editor = editorOf("<p>Hei</p>");
    expect(contentOf(editor.getHTML(), editor.getText())).toBe("<p>Hei</p>");
  });
});

describe("textProblem", () => {
  it("takes a text of the API's length, and not one more", () => {
    expect(textProblem("é".repeat(maxTextLength))).toBeNull();
    expect(textProblem("é".repeat(maxTextLength + 1))).toBe("textTooLong");
    // An emoji is one character to the API.
    expect(textProblem("😀".repeat(maxTextLength))).toBeNull();
  });

  it("refuses what the API refuses: U+0000, half a pair, an image", () => {
    expect(textProblem("<p>a\u0000</p>")).toBe("textInvalid");
    expect(textProblem("<p>a\ud800</p>")).toBe("textInvalid");
    expect(textProblem('<p><IMG src="x"></p>')).toBe("textInvalid");
    expect(textProblem("<p><image/></p>")).toBe("textInvalid");
    expect(textProblem("<p>&lt;img src=x&gt; <imagine></p>")).toBeNull();
  });
});
