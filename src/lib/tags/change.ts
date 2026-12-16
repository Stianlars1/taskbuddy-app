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

/**
 * What the dialog sends for a tag as it is and as the user left the fields:
 * the name only when it is another (case counts: "design" to "Design" is a
 * rename), the colour only when it is another than the one shown (`tone`). A
 * tag with no colour of its own is shown in its name's, and keeps none when
 * that one is left as it is. Null when nothing changed.
 */
export function tagChangeOf(
  tag: { id: number; name: string; tone: TagTone },
  fields: { name: string; tone: TagTone },
): TagChangeInput | null {
  const name = fields.name.trim();
  const change: TagChangeInput = { tagId: tag.id };
  if (name !== tag.name) change.name = name;
  if (fields.tone !== tag.tone) change.color = fields.tone;
  return change.name === undefined && change.color === undefined
    ? null
    : change;
}
