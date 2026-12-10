import {
  type ChildNode,
  type Document,
  Element,
  hasChildren,
  type ParentNode,
  Text,
} from "domhandler";
import { DomUtils } from "htmlparser2";

// The old app's editor (Quill 2) stores its own HTML, not the HTML a reader
// expects. Its lists are the odd part: every list is an <ol>, each item says in
// `data-list` whether it is a bullet or a number, bullet and numbered items sit
// side by side in one <ol>, and nesting is a class (`ql-indent-2`) on a flat
// row of items. Read as it is, every bullet list is a numbered one.

type ListType = "bullet" | "ordered";

// Quill allows eight levels.
const deepest = 8;

function typeOf(item: Element, list: Element): ListType {
  switch (item.attribs["data-list"]) {
    case "ordered":
      return "ordered";
    // Quill's checklists have no counterpart here: they read as bullets.
    case "bullet":
    case "checked":
    case "unchecked":
      return "bullet";
    default:
      return list.name === "ol" ? "ordered" : "bullet";
  }
}

function indentOf(item: Element): number {
  const match = /(?:^|\s)ql-indent-(\d+)(?:\s|$)/.exec(
    item.attribs.class ?? "",
  );
  return match ? Math.min(Number(match[1]), deepest) : 0;
}

const isItem = (node: ChildNode): node is Element =>
  node instanceof Element && node.name === "li";

/** A list Quill wrote: one item, at least, says what kind it is or how deep. */
function isQuillList(node: ChildNode): node is Element {
  return (
    node instanceof Element &&
    (node.name === "ol" || node.name === "ul") &&
    node.children.some(
      (child) =>
        isItem(child) &&
        ("data-list" in child.attribs ||
          /(?:^|\s)ql-indent-\d/.test(child.attribs.class ?? "")),
    )
  );
}

/** Gives `parent` these children, and each child its place among them. */
function setChildren(parent: ParentNode, children: ChildNode[]): void {
  parent.children = children;
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    child.parent = parent;
    child.prev = children[i - 1] ?? null;
    child.next = children[i + 1] ?? null;
  }
}

/**
 * The lists that `list` holds, as HTML writes them: one <ul> or <ol> per run of
 * items of one kind, and an item that is deeper than the one before it in a
 * list inside that one. A jump of more than one level is one level, and an
 * item that comes back to a level between two is on the deeper one.
 *
 * Children are pushed onto arrays, not moved one by one with DomUtils (each
 * such move searches the parent's children): `tidy` sets every parent's
 * children, and their links, when it reaches that parent.
 */
function regroup(list: Element): Element[] {
  const roots: Element[] = [];
  const open: { list: Element; type: ListType; indent: number }[] = [];
  let lastItem: Element | null = null;

  for (const child of list.children) {
    if (!isItem(child)) {
      // Only items belong in a list. Anything else that has text is kept, in
      // the item before it.
      const text = DomUtils.textContent(child).trim();
      if (text && lastItem) lastItem.children.push(child);
      continue;
    }
    const type = typeOf(child, list);
    const indent = indentOf(child);
    // Back up to this item's level. A list that was opened deeper than the
    // level below it stands for every level between the two.
    while (open.length > 0 && open.at(-1)!.indent > indent) {
      const below = open.at(-2);
      if (!below || below.indent < indent) {
        open.at(-1)!.indent = indent;
        break;
      }
      open.pop();
    }
    if (open.at(-1)?.indent === indent && open.at(-1)!.type !== type) {
      open.pop();
    }
    let level = open.at(-1);
    if (!level || level.indent < indent) {
      const fresh = new Element(type === "ordered" ? "ol" : "ul", {});
      // The parent item of a deeper list is the last item of the list above:
      // only items are pushed onto a list made here.
      const parentItem = level?.list.children.at(-1);
      if (parentItem) (parentItem as Element).children.push(fresh);
      else roots.push(fresh);
      level = { list: fresh, type, indent };
      open.push(level);
    }
    // What made it a Quill item is spent: the lists made here are not Quill's.
    delete child.attribs["data-list"];
    delete child.attribs.class;
    level.list.children.push(child);
    lastItem = child;
  }
  return roots;
}

const isMarker = (node: ChildNode): boolean =>
  node instanceof Element &&
  node.name === "span" &&
  /(?:^|\s)ql-ui(?:\s|$)/.test(node.attribs.class ?? "");

const isImage = (node: ChildNode): boolean =>
  node instanceof Element && node.name === "img";

/** True when `node` holds text that is shown: not in an element of `dropped`
 * or a Quill marker, not only white space. Stops at the first such text. */
function hasText(node: ChildNode, dropped: ReadonlySet<string>): boolean {
  const waiting: ChildNode[] = [node];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (next instanceof Text) {
      if (next.data.trim()) return true;
    } else if (
      next instanceof Element &&
      !dropped.has(next.name) &&
      !isMarker(next)
    ) {
      for (const child of next.children) waiting.push(child);
    }
  }
  return false;
}

/**
 * Rewrites, in place, what Quill 2 wrote into HTML a reader (and an editor
 * such as Tiptap) reads as meant: real bullet and numbered lists, nested, and
 * without Quill's own markers (`span.ql-ui`). Lists that are already ordinary
 * HTML are left alone.
 *
 * Also takes out, so that the sanitiser after this has less to do: images (the
 * number is returned), the elements named in `dropped` with all they hold
 * (which the sanitiser would drop the same way), and links with no text left
 * in them (an image that was taken out).
 *
 * One pass, without recursion, that visits each node a bounded number of
 * times: the text can be long. (A link's text is looked for in what it holds,
 * as deep as the caller lets a text go; `textContent` in `regroup` is
 * recursive: the caller bounds the depth.)
 */
export function tidy(document: Document, dropped: ReadonlySet<string>): number {
  let images = 0;
  const waiting: ParentNode[] = [document];
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    const children: ChildNode[] = [];
    for (const child of node.children) {
      if (isMarker(child)) continue;
      if (isImage(child)) {
        images += 1;
        continue;
      }
      if (child instanceof Element) {
        if (dropped.has(child.name)) continue;
        if (child.name === "a" && !hasText(child, dropped)) continue;
      }
      if (isQuillList(child)) {
        for (const root of regroup(child)) children.push(root);
      } else {
        children.push(child);
      }
    }
    setChildren(node, children);
    for (const child of children) {
      if (hasChildren(child)) waiting.push(child);
    }
  }
  return images;
}
