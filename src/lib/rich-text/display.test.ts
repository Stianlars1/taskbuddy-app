import { describe, expect, it } from "vitest";

import { textForDisplay } from "./display";

const ui = '<span class="ql-ui" contenteditable="false"></span>';
function html(source: string): string {
  const text = textForDisplay(source);
  if (text.kind !== "html") throw new Error(`Not shown: ${text.kind}`);
  return text.html;
}

describe("textForDisplay: what Quill 2 wrote", () => {
  it("shows a bullet list as a bullet list", () => {
    expect(
      html(
        `<p>Forsiden skal vise <strong>uten lyd</strong>.</p><ol><li data-list="bullet">${ui}Høyst 20 sekunder</li><li data-list="bullet">${ui}Stillbilde</li></ol>`,
      ),
    ).toBe(
      "<p>Forsiden skal vise <strong>uten lyd</strong>.</p><ul><li>Høyst 20 sekunder</li><li>Stillbilde</li></ul>",
    );
  });

  it("keeps a numbered list numbered", () => {
    expect(
      html(
        `<ol><li data-list="ordered">${ui}En</li><li data-list="ordered">${ui}To</li></ol>`,
      ),
    ).toBe("<ol><li>En</li><li>To</li></ol>");
  });

  it("splits bullet and numbered items that Quill keeps in one list", () => {
    expect(
      html(
        `<ol><li data-list="ordered">${ui}En</li><li data-list="bullet">${ui}Punkt</li><li data-list="bullet">${ui}Punkt 2</li><li data-list="ordered">${ui}To</li></ol>`,
      ),
    ).toBe(
      "<ol><li>En</li></ol><ul><li>Punkt</li><li>Punkt 2</li></ul><ol><li>To</li></ol>",
    );
  });

  it("nests items by their indent", () => {
    expect(
      html(
        `<ol><li data-list="ordered">${ui}En</li><li data-list="ordered" class="ql-indent-1">${ui}a</li><li data-list="bullet" class="ql-indent-1">${ui}b</li><li data-list="bullet" class="ql-indent-2">${ui}c</li><li data-list="ordered">${ui}To</li></ol>`,
      ),
    ).toBe(
      "<ol><li>En<ol><li>a</li></ol><ul><li>b<ul><li>c</li></ul></li></ul></li><li>To</li></ol>",
    );
  });

  it("makes a jump of several levels one level", () => {
    expect(
      html(
        `<ol><li data-list="bullet">${ui}a</li><li data-list="bullet" class="ql-indent-3">${ui}b</li><li data-list="bullet" class="ql-indent-1">${ui}c</li></ol>`,
      ),
    ).toBe("<ul><li>a<ul><li>b</li><li>c</li></ul></li></ul>");
  });

  it("starts with a deep item when the list does", () => {
    expect(
      html(
        `<ol><li data-list="bullet" class="ql-indent-2">${ui}a</li><li data-list="bullet">${ui}b</li><li data-list="ordered">${ui}c</li></ol>`,
      ),
    ).toBe("<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>");
  });

  it("reads Quill's checklist items as bullets", () => {
    expect(
      html(
        `<ol><li data-list="checked">${ui}Ferdig</li><li data-list="unchecked">${ui}Ikke</li></ol>`,
      ),
    ).toBe("<ul><li>Ferdig</li><li>Ikke</li></ul>");
  });

  it("leaves lists that are ordinary HTML as they are", () => {
    expect(html("<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>")).toBe(
      "<ul><li><p>a</p><ul><li><p>b</p></li></ul></li></ul>",
    );
  });

  it("nests the items of an older Quill's <ul> by their indent", () => {
    expect(
      html('<ul><li>a</li><li class="ql-indent-1">b</li></ul><p>x</p>'),
    ).toBe("<ul><li>a<ul><li>b</li></ul></li></ul><p>x</p>");
  });

  it("keeps empty lines, alignment and headings as text", () => {
    expect(
      html(
        '<h1>Tittel</h1><h2>Under</h2><h3>Tre</h3><p class="ql-align-center">Midt</p><p><br></p><p>Slutt</p>',
      ),
    ).toBe(
      "<h4>Tittel</h4><h5>Under</h5><h6>Tre</h6><p>Midt</p><p><br /></p><p>Slutt</p>",
    );
  });

  it("keeps Quill's inline formatting", () => {
    expect(
      html(
        "<p><strong>f</strong> <em>k</em> <u>u</u> <s>s</s> <b>b</b> <i>i</i> <strike>x</strike> <code>c</code></p>",
      ),
    ).toBe(
      "<p><strong>f</strong> <em>k</em> <u>u</u> <s>s</s> <strong>b</strong> <em>i</em> <s>x</s> <code>c</code></p>",
    );
  });
});

describe("textForDisplay: links", () => {
  it("opens a web link in a new tab that cannot reach back", () => {
    expect(
      html(
        '<p><a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer" target="_blank">lenke</a></p>',
      ),
    ).toBe(
      '<p><a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer nofollow" target="_blank">lenke</a></p>',
    );
  });

  it.each([
    [" HTTPS://example.com/x", "https://example.com/x"],
    ["https:\\\\example.com/x", "https://example.com/x"],
    ["https:\t//example.com", "https://example.com/"],
    ["http://example.com", "http://example.com/"],
    ["mailto:a@example.com", "mailto:a@example.com"],
  ])("keeps %j written in full, as a browser reads it", (href, kept) => {
    expect(html(`<a href="${href}">h</a>`)).toBe(
      `<a href="${kept}" rel="noopener noreferrer nofollow" target="_blank">h</a>`,
    );
  });

  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    " javascript:alert(1)",
    "jav&#x09;ascript:alert(1)",
    "jav&#x0A;ascript:alert(1)",
    "&#106;avascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "//evil.example/x",
    "file:///etc/passwd",
    // An address without a scheme leads into this app.
    "/api/v2/tasks/1",
    "?task=1",
    "#main",
    "/%2e%2e/%2e%2e/x",
    "tasks/1",
    "&#x0;javascript:alert(1)",
    "&#x0;https://example.com",
    "",
    // A scheme without a host is read against this app's own address.
    "https:?task=1",
    "https:/api/v2/tasks/1",
    "HTTPS:#main",
    "http:/x",
    // Space a browser does not ignore: the address would be relative.
    "&nbsp;https://../../api/v2/tasks/1",
    "&#xFEFF;https://example.com",
    "&#x3000;https://example.com",
    "&nbsp;mailto:a@example.com",
  ])("drops the address %j and keeps the text", (href) => {
    expect(html(`<p><a href="${href}">klikk</a></p>`)).toBe(
      '<p><a rel="noopener noreferrer nofollow" target="_blank">klikk</a></p>',
    );
  });
});

describe("textForDisplay: what must never reach the page", () => {
  it.each([
    ["a script", "<p>a</p><script>alert(1)</script>", "<p>a</p>"],
    ["a script that is not closed", "<p>a</p><script>alert(1)", "<p>a</p>"],
    ["a style", "<style>p{color:red}</style><p>a</p>", "<p>a</p>"],
    [
      "an event handler",
      '<p onclick="alert(1)" onmouseover="alert(2)">a</p>',
      "<p>a</p>",
    ],
    ["a style attribute", '<p style="color:red">a</p>', "<p>a</p>"],
    ["an id and a class", '<p id="x" class="y">a</p>', "<p>a</p>"],
    [
      "an iframe",
      '<iframe src="https://evil.example">x</iframe><p>a</p>',
      "<p>a</p>",
    ],
    [
      "an svg with a script",
      '<svg><script>alert(1)</script><a href="javascript:alert(1)">x</a></svg><p>a</p>',
      "<p>a</p>",
    ],
    [
      "math",
      "<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>",
      "",
    ],
    [
      "a form",
      '<form action="https://evil.example"><input name="p" value="v"><button>Send</button></form>',
      "Send",
    ],
    ["an object", '<object data="x.swf">x</object>', ""],
    ["a meta refresh", '<meta http-equiv="refresh" content="0;url=x">', ""],
    ["a base", '<base href="https://evil.example/">', ""],
    ["a comment", "<!-- <script>alert(1)</script> --><p>a</p>", "<p>a</p>"],
    [
      "a noscript trick",
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
      "",
    ],
    [
      "a template",
      "<template><script>alert(1)</script></template><p>a</p>",
      "<p>a</p>",
    ],
    [
      "a span's colour",
      '<p><span style="color: rgb(230, 0, 0);">rød</span></p>',
      "<p>rød</p>",
    ],
  ])("drops %s", (_name, source, expected) => {
    expect(html(source)).toBe(expected);
  });

  it("escapes text that looks like markup", () => {
    expect(html("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>")).toBe(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>",
    );
  });

  it("allows no attribute on a list item, whatever Quill or anyone wrote", () => {
    expect(
      html(
        `<ol><li data-list="bullet" onclick="alert(1)" style="x" class="ql-indent-0 evil">${ui}a</li></ol>`,
      ),
    ).toBe("<ul><li>a</li></ul>");
  });
});

describe("textForDisplay: images", () => {
  it("takes images out and counts them", () => {
    expect(
      textForDisplay(
        '<p>Før<img src="data:image/png;base64,iVBORw0KGgo="> etter</p><p><img src="https://example.com/x.png" onerror="alert(1)"></p>',
      ),
    ).toEqual({
      kind: "html",
      html: "<p>Før etter</p><p></p>",
      hasText: true,
      removedImages: 2,
    });
  });

  it("drops a link with nothing to read in it", () => {
    expect(
      html(
        '<p>a <a href="https://e.x/"> <script>x</script><span class="ql-ui"></span></a>b</p>',
      ),
    ).toBe("<p>a b</p>");
  });

  it("drops a link whose only text is in Quill's marker", () => {
    expect(
      html('<p><a href="https://e.x/"><span class="ql-ui">x</span></a>b</p>'),
    ).toBe("<p>b</p>");
  });

  it("keeps a link whose text is further in", () => {
    expect(
      html('<a href="https://e.x/"><strong> <em>x</em></strong></a>'),
    ).toBe(
      '<a href="https://e.x/" rel="noopener noreferrer nofollow" target="_blank"><strong> <em>x</em></strong></a>',
    );
  });

  it("drops a link that held only an image", () => {
    expect(
      textForDisplay(
        '<p><a href="https://example.com"><img src="x.png"></a>tekst</p>',
      ),
    ).toEqual({
      kind: "html",
      html: "<p>tekst</p>",
      hasText: true,
      removedImages: 1,
    });
  });

  it("says there is nothing to read when only images were there", () => {
    expect(textForDisplay('<p><img src="x.png"></p>')).toEqual({
      kind: "html",
      html: "<p></p>",
      hasText: false,
      removedImages: 1,
    });
  });
});

describe("textForDisplay: empty texts", () => {
  it.each(["", "<p><br></p>", "<p> </p><p>&nbsp;</p>", "<script>x</script>"])(
    "has no text in %j",
    (source) => {
      expect(textForDisplay(source)).toEqual(
        expect.objectContaining({ kind: "html", hasText: false }),
      );
    },
  );

  it("has text in plain text that is not HTML", () => {
    expect(textForDisplay("Bare tekst")).toEqual({
      kind: "html",
      html: "Bare tekst",
      hasText: true,
      removedImages: 0,
    });
  });
});
