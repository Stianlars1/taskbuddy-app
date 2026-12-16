import { z } from "zod";

import { isCalendarDay } from "@/lib/date/calendar";

import { tagTones } from "./columns";

// The shapes of /api/v2/boards. Shared by the server, which parses the API's
// answers, and the board in the browser, which gets them as props.

export const idSchema = z.number().int().positive();
const id = idSchema;

export const boardSummarySchema = z.object({
  id,
  name: z.string(),
  isDefault: z.boolean(),
  /** Every card on the board, those in the bin included. */
  taskCount: z.number().int().nonnegative(),
  /** The cards that are not cancelled or deleted: the ones in the lanes. */
  visibleTaskCount: z.number().int().nonnegative(),
});

export const boardSummariesSchema = z.array(boardSummarySchema);

export const priorities = ["LOW", "MEDIUM", "HIGH"] as const;

export const prioritySchema = z.enum(priorities);
export const dueDateSchema = z
  .string()
  .refine(isCalendarDay, "Not a calendar day.")
  .nullable();
/**
 * A colour the user chose for a tag, or null for none. A colour this app does
 * not know (a later API with more of them) reads as none: the tag then takes
 * its colour from its name rather than failing the whole board.
 */
export const tagColorSchema = z.enum(tagTones).nullable().catch(null);

/** `color` is optional: an API before V6 sends none. */
export const tagSchema = z.object({
  id,
  name: z.string(),
  color: tagColorSchema.optional(),
});

/** Today only the board's owner can be assigned. */
export const assigneeSchema = z.object({
  id,
  /** One or two letters, or "" when the user has no name. */
  initials: z.string(),
  name: z.string(),
});

export const cardSchema = z.object({
  id,
  title: z.string(),
  priority: prioritySchema.nullable(),
  dueDate: dueDateSchema,
  tags: z.array(tagSchema),
  commentCount: z.number().int().nonnegative(),
  attachmentCount: z.number().int().nonnegative(),
  /** Always there: 0 of 0 is a card without a checklist. */
  checklist: z.object({
    done: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  }),
  assignee: assigneeSchema.nullable(),
});

export const columnSchema = z.object({
  statusId: id,
  code: z.string(),
  name: z.string(),
  cards: z.array(cardSchema),
});

export const boardSchema = z.object({
  id,
  name: z.string(),
  isDefault: z.boolean(),
  /** Goes up with every move: a move names the version it was made on. */
  version: z.number().int().nonnegative(),
  columns: z.array(columnSchema),
});

export type BoardSummary = z.output<typeof boardSummarySchema>;
export type Card = z.output<typeof cardSchema>;
export type Column = z.output<typeof columnSchema>;
export type Board = z.output<typeof boardSchema>;
export type Priority = (typeof priorities)[number];
