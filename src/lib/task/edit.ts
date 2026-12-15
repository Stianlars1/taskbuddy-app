import { z } from "zod";

import { type Priority, priorities } from "@/lib/board/schema";
import { type CalendarDay, isCalendarDay } from "@/lib/date/calendar";
import { textProblem } from "@/lib/rich-text/editor-text";

import type { Task } from "./schema";

// What the panel edits, shared by the form in the browser and the action that
// saves it. Days stay "YYYY-MM-DD" text all the way to the API.

/** The longest title the API takes, in code points. */
export const maxTitleLength = 255;

/**
 * As the API takes a title: trimmed, 1 to 255 characters counted as code
 * points (an emoji is one), no control characters (a tab or a line break
 * pasted into the field included, and the line and paragraph separators
 * U+2028 and U+2029), and no half of a surrogate pair.
 */
export const titleSchema = z
  .string()
  .trim()
  .refine((title) => {
    const length = Array.from(title).length;
    return length >= 1 && length <= maxTitleLength;
  })
  .refine((title) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(title))
  // With the u flag, the range matches only a surrogate that has no partner.
  .refine((title) => !/[\ud800-\udfff]/u.test(title));

/**
 * The first due date the API takes: before it, the old app's "no date"
 * placeholder (1970-01-01) would read back as no date.
 */
export const firstDueDay: CalendarDay = "1970-01-02";

export const dueDaySchema = z
  .string()
  .refine((day) => isCalendarDay(day) && day >= firstDueDay);

/** The most tags a task takes (the API's limit). */
export const maxTags = 30;

/**
 * A tag's name, as the API takes it: by the rules of a title (a tag's column
 * is as long). The API finds a tag by its exact name and adds one it does not
 * have.
 */
export const tagNameSchema = titleSchema;

/** The fields of a task the panel edits, as the task has them. */
export type TaskValues = {
  title: string;
  dueDate: CalendarDay | null;
  priority: Priority | null;
  /** Today only the task's owner (the user) can be assigned. */
  assigneeId: number | null;
  statusId: number | null;
  /** The tags' names. */
  tags: string[];
};

export function taskValuesOf(task: Task): TaskValues {
  return {
    title: task.title,
    dueDate: task.dueDate,
    priority: task.priority,
    assigneeId: task.assignee?.id ?? null,
    statusId: task.statusId,
    tags: task.tags.map(({ name }) => name),
  };
}

/** True when both hold the same names, in any order. */
export function sameTags(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const sorted = (list: readonly string[]) => [...list].sort();
  const [x, y] = [sorted(a), sorted(b)];
  return x.every((name, index) => name === y[index]);
}

/** Whether a field holds the same value in both: tags by their names. */
export function sameField(
  field: keyof TaskValues,
  a: TaskValues,
  b: TaskValues,
): boolean {
  return field === "tags" ? sameTags(a.tags, b.tags) : a[field] === b[field];
}

/**
 * A patch of a task: a field left out is left as it is, `null` removes the
 * due date, the priority or the assignee. `tags` are the task's tags after the
 * patch, by name (`[]`: none).
 */
export type TaskChanges = {
  title?: string;
  dueDate?: CalendarDay | null;
  priority?: Priority | null;
  assigneeId?: number | null;
  tags?: string[];
  /** The text (HTML), or null for none. */
  content?: string | null;
  /** Only null, and only with `content`: the old plain text is folded into it. */
  description?: null;
};

/** A text as the API takes it (V2RichText): see `textProblem`. */
export const contentSchema = z
  .string()
  .refine((html) => html.trim() !== "" && textProblem(html) === null);

export const taskChangesSchema = z
  .strictObject({
    title: titleSchema.optional(),
    dueDate: dueDaySchema.nullable().optional(),
    priority: z.enum(priorities).nullable().optional(),
    assigneeId: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER)
      .nullable()
      .optional(),
    tags: z.array(tagNameSchema).max(maxTags).optional(),
    content: contentSchema.nullable().optional(),
    description: z.null().optional(),
  })
  .refine(
    // The API takes `description: null` only beside a new text: a key that
    // holds undefined is dropped from the patch, so the value counts.
    (changes) =>
      changes.description === undefined || changes.content !== undefined,
  );

/**
 * What differs between the task as saved and as edited: the patch, with only
 * the fields that changed, and the status to move to when that changed. The
 * title counts as changed only when it differs once both are trimmed: a title
 * the old app stored with a space at the end is not a change.
 */
export function changesBetween(
  saved: TaskValues,
  edited: TaskValues,
): { changes: TaskChanges; statusId?: number } {
  const changes: TaskChanges = {};
  const title = edited.title.trim();
  if (title !== saved.title.trim()) changes.title = title;
  if (edited.dueDate !== saved.dueDate) changes.dueDate = edited.dueDate;
  if (edited.priority !== saved.priority) changes.priority = edited.priority;
  if (edited.assigneeId !== saved.assigneeId) {
    changes.assigneeId = edited.assigneeId;
  }
  if (!sameTags(edited.tags, saved.tags)) changes.tags = edited.tags;
  const status =
    edited.statusId !== null && edited.statusId !== saved.statusId
      ? { statusId: edited.statusId }
      : {};
  return { changes, ...status };
}

/** The fields of `TaskValues`, in the order the panel shows them. */
export const taskFields = [
  "title",
  "dueDate",
  "priority",
  "assigneeId",
  "statusId",
  "tags",
] as const satisfies readonly (keyof TaskValues)[];

/**
 * The form's values after a save. `edited` is the form now, `sent` as it was
 * when Save was pressed. A field the server sent back (`saved`) takes its
 * value (`now`: a title trimmed, say), unless it was changed again while the
 * save was on its way, or it is the status and its move was not saved: those
 * stay as edited, so that they can be saved.
 */
export function editedAfterSave(
  edited: TaskValues,
  sent: TaskValues,
  now: TaskValues,
  saved: Partial<TaskValues>,
  statusSaved: boolean,
): TaskValues {
  const next = { ...edited };
  for (const field of taskFields) {
    if (!(field in saved)) continue;
    if (field === "statusId" && !statusSaved) continue;
    if (!sameField(field, edited, sent)) continue;
    (next as Record<string, unknown>)[field] = now[field];
  }
  return next;
}

/** True when nothing would be saved. */
export function isUnchanged(saved: TaskValues, edited: TaskValues): boolean {
  const { changes, statusId } = changesBetween(saved, edited);
  return Object.keys(changes).length === 0 && statusId === undefined;
}
