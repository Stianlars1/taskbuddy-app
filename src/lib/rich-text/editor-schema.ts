import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";

import { linkAddress } from "./link";

// What the task's text can hold in the editor. Kept to what the read view
// shows (display.ts's allow-list), so that a saved text reads back as it was
// written. There is no image node: a picture pasted, dropped or in an old text
// cannot be in what is saved (Stian: "Fjern bilder").

/** The heading levels the editor writes; the read view shows them as h4-h6. */
export const headingLevels = [1, 2, 3] as const;

/** A link may lead only to a web address with its host, or to mail. */
export const isAllowedLink = (href: string) => linkAddress(href) !== null;

export function textExtensions(placeholder = "") {
  return [
    StarterKit.configure({
      heading: { levels: [...headingLevels] },
      // The read view has no rule; a node added after the last one would make
      // a text that was only opened look changed.
      horizontalRule: false,
      trailingNode: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: "https",
        // Checked when a link is pasted, typed, set or rendered.
        isAllowedUri: isAllowedLink,
        HTMLAttributes: {
          rel: "noopener noreferrer nofollow",
          target: "_blank",
        },
      },
    }),
    Placeholder.configure({ placeholder }),
  ];
}
