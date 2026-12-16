import { z } from "zod";

import { type TagTone, tagTones } from "@/lib/board/columns";
import { idSchema } from "@/lib/board/schema";
import { maxTitleLength, tagNameSchema } from "@/lib/task/edit";

// The rules of Settings › Tagger, shared by the dialog in the browser and the
// actions that send a change to the API. The API checks them again.

/** The longest tag name the API takes, in code points: a title's length. */
export const maxTagNameLength = maxTitleLength;

/** Why a tag name is not taken, before anything is sent. */
export type TagNameProblem = "blank" | "long" | "invalid";

/**
 * What is wrong with a name the user typed, or null when the API would take
 * it: trimmed, 1 to 255 code points, no control characters (a task's tag
 * names have the same rules).
 */
export function tagNameProblem(name: string): TagNameProblem | null {
  const trimmed = name.trim();
  if (trimmed === "") return "blank";
  if (Array.from(trimmed).length > maxTagNameLength) return "long";
  return tagNameSchema.safeParse(trimmed).success ? null : "invalid";
}

export const tagColorChoiceSchema = z.enum(tagTones);

/**
 * A change as the dialog sends it: the tag and only what changed. An empty
 * change is no change.
 */
export const tagChangeSchema = z
  .strictObject({
    tagId: idSchema.max(Number.MAX_SAFE_INTEGER),
    name: tagNameSchema.optional(),
    color: tagColorChoiceSchema.optional(),
  })
  .refine(({ name, color }) => name !== undefined || color !== undefined);

export type TagChangeInput = z.input<typeof tagChangeSchema>;

/** A tag as Settings shows it: its colour, and the one stored, if any. */
export type ShownTag = {
  id: number;
  name: string;
  /** The colour it is shown in: the stored one, else its name's. */
  tone: TagTone;
  /** The colour the user chose for it, or null: then it takes its name's. */
  color: TagTone | null;
};

/**
 * What is wrong with the name in the dialog, or null. A name the user did not
 * touch is not judged: a tag from before these rules (a control character,
 * more than 255 characters) can still get a new colour.
 */
export function tagNameProblemFor(
  tag: Pick<ShownTag, "name">,
  name: string,
): TagNameProblem | null {
  return name === tag.name ? null : tagNameProblem(name);
}

/**
 * What the dialog sends for a tag as it is and as the user left the fields,
 * or null when nothing changed:
 * - the name only when the user changed it and it is another after trimming
 *   (case counts: "design" to "Design" is a rename). One not touched is not
 *   sent: the API trims less than JavaScript does ("Old" + a no-break space
 *   would become a rename to "Old");
 * - the colour when it is another than the one shown (`tone`), and also when
 *   the name changes and the tag has no colour of its own: it would then take
 *   the new name's, and not the one the user saw in the dialog.
 */
export function tagChangeOf(
  tag: ShownTag,
  fields: { name: string; tone: TagTone },
): TagChangeInput | null {
  const change: TagChangeInput = { tagId: tag.id };
  if (fields.name !== tag.name) {
    const name = fields.name.trim();
    if (name !== tag.name) change.name = name;
  }
  if (
    fields.tone !== tag.tone ||
    (change.name !== undefined && tag.color === null)
  ) {
    change.color = fields.tone;
  }
  return change.name === undefined && change.color === undefined
    ? null
    : change;
}
