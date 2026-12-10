import { z } from "zod";

import {
  dueDateSchema,
  idSchema,
  prioritySchema,
  tagSchema,
} from "@/lib/board/schema";
import type { DueState } from "@/lib/date/calendar";

import type { SearchStatusCode } from "./query";

// The shapes of a search: the API's answer (read by the server), and the one
// the app's own search route gives the palette (read by the browser).

/** One row of `GET /api/v2/search` (SearchHitDto). */
export const apiHitSchema = z.object({
  id: idSchema,
  title: z.string(),
  statusId: idSchema.nullable(),
  /** The user's boards the task is on, sorted; empty for a task on none. */
  boardIds: z.array(idSchema),
  priority: prioritySchema.nullable(),
  dueDate: dueDateSchema,
  tags: z.array(tagSchema),
});

export const apiHitsSchema = z.array(apiHitSchema);
export type ApiHit = z.output<typeof apiHitSchema>;

const statusCodes = [
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "ON_HOLD",
  "CANCELLED",
  "DELETED",
  "CREATED",
] as const satisfies readonly SearchStatusCode[];

const dueStates = [
  "overdue",
  "today",
  "thisWeek",
  "later",
  "done",
] as const satisfies readonly (DueState | "done")[];

/**
 * A hit as the palette shows it. Board names and the due date's text are
 * settled on the server, as the board settles its cards'.
 */
export const hitSchema = z.object({
  id: idSchema,
  title: z.string(),
  status: z.enum(statusCodes).nullable(),
  /** The user's boards the task is on, lowest id first. */
  boards: z.array(z.object({ id: idSchema, name: z.string() })),
  priority: prioritySchema.nullable(),
  due: z.object({ label: z.string(), state: z.enum(dueStates) }).nullable(),
  tags: z.array(tagSchema),
});

export type Hit = z.output<typeof hitSchema>;

/**
 * What the app's search route answers, whatever its HTTP status:
 * - `found`: the hits, best first (none is "no hits");
 * - `busy`: the API runs as many searches as it takes (429 SEARCH_BUSY);
 * - `unavailable`: the search took too long and was stopped (503);
 * - `signedOut`: there is no session, or the API no longer takes it;
 * - `invalid`: the query is not one the API takes (nothing was asked);
 * - `failed`: anything else.
 */
export const answerSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("found"), hits: z.array(hitSchema) }),
  z.object({
    status: z.enum(["busy", "unavailable", "signedOut", "invalid", "failed"]),
  }),
]);

export type SearchAnswer = z.output<typeof answerSchema>;
