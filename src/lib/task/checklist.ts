import { z } from "zod";

import { idSchema } from "@/lib/board/schema";

import { checklistItemSchema } from "./schema";

// A task's checklist as the panel changes it, shared by the list in the
// browser and the action that writes it. Every write goes to the API at once
// (not behind the panel's Save), and the API answers the whole checklist.

/** The longest item text the API takes, in code points. */
export const maxItemLength = 500;

/** The most items a checklist has (the API's CHECKLIST_FULL past it). */
export const maxItems = 100;

/**
 * As the API takes an item's text (V2Text.line): trimmed, 1 to 500 code
 * points, no control characters (a tab or a line break included, and U+2028,
 * U+2029) and no half of a surrogate pair. Checked before it is trimmed, as
 * the API does: " x\t" is refused.
 */
export const itemTextSchema = z
  .string()
  .refine((text) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(text))
  // With the u flag, the range matches only a surrogate that has no partner.
  .refine((text) => !/[\ud800-\udfff]/u.test(text))
  .trim()
  .refine((text) => {
    const length = Array.from(text).length;
    return length >= 1 && length <= maxItemLength;
  });

/** What every checklist endpoint answers: the whole list, top first. */
export const checklistSchema = z.object({
  taskId: idSchema,
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  items: z.array(checklistItemSchema),
});

export type ChecklistItem = z.output<typeof checklistItemSchema>;
export type ChecklistAnswer = z.output<typeof checklistSchema>;

const index = z.number().int().nonnegative().max(maxItems);
const id = idSchema.max(Number.MAX_SAFE_INTEGER);

/** One write to a checklist, as the panel asks for it. */
export const checklistChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("add"), text: itemTextSchema }),
  z.strictObject({
    kind: z.literal("tick"),
    itemId: id,
    done: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("rename"),
    itemId: id,
    text: itemTextSchema,
  }),
  z.strictObject({ kind: z.literal("move"), itemId: id, index }),
  z.strictObject({ kind: z.literal("remove"), itemId: id }),
]);

export type ChecklistChange = z.input<typeof checklistChangeSchema>;

/**
 * An item as the panel shows it: `pending` while an add is on its way (it has
 * no id the API knows yet, so it cannot be changed).
 */
export type ShownItem = ChecklistItem & { pending?: true };

/**
 * The list as it will be once `change` is written: what the panel shows while
 * the write is on its way. `newId` names an added item until the API gives it
 * its own. A change to an item that is not there changes nothing.
 */
export function applyChange(
  items: readonly ShownItem[],
  change: ChecklistChange,
  newId: number,
): ShownItem[] {
  switch (change.kind) {
    case "add":
      return [
        ...items,
        { id: newId, text: change.text.trim(), done: false, pending: true },
      ];
    case "tick":
      return items.map((item) =>
        item.id === change.itemId ? { ...item, done: change.done } : item,
      );
    case "rename":
      return items.map((item) =>
        item.id === change.itemId
          ? { ...item, text: change.text.trim() }
          : item,
      );
    case "move": {
      const from = items.findIndex(({ id }) => id === change.itemId);
      if (from < 0) return [...items];
      const others = items.filter(({ id }) => id !== change.itemId);
      const to = Math.min(change.index, others.length);
      others.splice(to, 0, items[from]);
      return others;
    }
    case "remove":
      return items.filter(({ id }) => id !== change.itemId);
  }
}

/** The done and total counts of a list, as the API counts them. */
export function countsOf(items: readonly ChecklistItem[]): {
  done: number;
  total: number;
} {
  return {
    done: items.filter(({ done }) => done).length,
    total: items.length,
  };
}
