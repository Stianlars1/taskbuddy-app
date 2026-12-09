import { type ChildNode, type Document, Element } from "domhandler";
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

/**
 * The lists that `list` holds, as HTML writes them: one <ul> or <ol> per run of
 * items of one kind, and an item that is deeper than the one before it in a
 * list inside that one. A jump of more than one level is one level, and an
 * item that comes back to a level between two is on the deeper one.
 */
function regroup(list: Element): Element[] {
  const roots: Element[] = [];
  const open: { list: Element; type: ListType; indent: number }[] = [];
  let lastItem: Element | null = null;

  for (const child of [...list.children]) {
    if (!isItem(child)) {
      // Only items belong in a list. Anything else that has text is kept, in
      // the item before it.
      const text = DomUtils.textContent(child).trim();
      if (text && lastItem) DomUtils.appendChild(lastItem, child);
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
      // The parent item of a deeper list is the last item of the list above.
      const parentItem = level ? level.list.children.findLast(isItem) : null;
      if (parentItem) DomUtils.appendChild(parentItem, fresh);
      else roots.push(fresh);
      level = { list: fresh, type, indent };
      open.push(level);
    }
    delete child.attribs["data-list"];
    DomUtils.appendChild(level.list, child);
    lastItem = child;
  }
  return roots;
}

/**
 * Rewrites, in place, what Quill 2 wrote into HTML a reader (and an editor
 * such as Tiptap) reads as meant: real bullet and numbered lists, nested, and
 * without Quill's own markers (`span.ql-ui`). Lists that are already ordinary
 * HTML are left alone.
 */
export function normaliseQuill(document: Document): void {
  for (const marker of DomUtils.findAll(
    (element) =>
      element.name === "span" &&
      /(?:^|\s)ql-ui(?:\s|$)/.test(element.attribs.class ?? ""),
    document.children,
  )) {
    DomUtils.removeElement(marker);
  }
  for (const list of DomUtils.findAll(isQuillList, document.children)) {
    for (const root of regroup(list)) DomUtils.prepend(list, root);
    DomUtils.removeElement(list);
  }
}
