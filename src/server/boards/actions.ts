"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { z } from "zod";

import { routing } from "@/i18n/routing";

import { isBoardId, moveBoardCard } from "../api/boards";
import { type ApiErrorKind, isApiError } from "../api/errors";
import { createTask } from "../api/tasks";
import { withAccessToken } from "../session/with-access-token";

// Anyone can call this with anything: the input is checked here, and the API
// checks again that the board and the card are the caller's.

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const moveSchema = z.object({
  boardId: z.string().refine(isBoardId),
  cardId: id,
  statusId: id,
  index: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  version: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});

export type MoveInput = z.input<typeof moveSchema>;

/**
 * - `moved`: the card is where it was dropped.
 * - `changed`: the board was changed elsewhere since the page read it, so the
 *   move was not made. The page gets the board as it is now.
 * - `failed`: the move was not made, for another reason.
 */
export type MoveResult = { status: "moved" | "changed" | "failed" };

/** The locale of the sign-in page a missing session ends on. */
const localeOf = (locale: string) =>
  hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;

// After these the board the page holds is not the board the API has: the page
// reads it again. After the others (the API is away, refuses or is not set
// up) a read would most likely fail too, and the page keeps what it shows.
const staleKinds: ReadonlySet<ApiErrorKind> = new Set([
  "conflict",
  "not_found",
  "validation",
]);

/**
 * Moves a card on a board, and has the page read the board again: the card's
 * place, the lanes' counts and the board's facts and version come from the
 * API, not from the browser. A missing session ends in sign-in.
 */
export async function moveCardAction(
  input: MoveInput,
  locale: string,
): Promise<MoveResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return { status: "failed" };
  const { boardId, cardId, ...place } = parsed.data;

  try {
    await withAccessToken(
      (token) => moveBoardCard(token, boardId, cardId, place),
      localeOf(locale),
    );
  } catch (error) {
    // A redirect to sign-in is not the API's error, and goes on.
    if (!isApiError(error)) throw error;
    if (staleKinds.has(error.kind)) refresh();
    if (error.kind === "conflict") return { status: "changed" };
    // The error names the kind, the status and the network fault (or the
    // paths of a shape the API broke), not the request or the token.
    console.error("Moving a card failed.", error);
    return { status: "failed" };
  }
  refresh();
  return { status: "moved" };
}

/** The longest title the API takes, in code points. */
const maxTitleLength = 255;

// As the API takes a title: trimmed, 1 to 255 characters counted as code
// points (an emoji is one), no control characters (a tab or a line break
// pasted into the field included, and the line and paragraph separators
// U+2028 and U+2029), and no half of a surrogate pair.
const titleSchema = z
  .string()
  .trim()
  .refine((title) => {
    const length = Array.from(title).length;
    return length >= 1 && length <= maxTitleLength;
  })
  .refine((title) => !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(title))
  // With the u flag, the range matches only a surrogate that has no partner.
  .refine((title) => !/[\ud800-\udfff]/u.test(title));

const createSchema = z.object({
  boardId: z
    .string()
    .refine(isBoardId)
    .transform(Number)
    .refine(Number.isSafeInteger),
  statusId: id,
  title: titleSchema,
});

export type CreateTaskInput = z.input<typeof createSchema>;

/**
 * - `created`: the task is at the bottom of its column.
 * - `changed`: the board was held by another change for too long, and nothing
 *   was made. The page gets the board as it is now; trying again is safe.
 * - `invalid`: the title cannot be used (empty, longer than 255 characters,
 *   with a control character such as a tab or a line break, or with half of
 *   a surrogate pair). Nothing was asked of the API.
 * - `unknown`: the API may have made the task, but its answer did not come
 *   back (no answer in time, a gateway's error) or was not one the app reads.
 *   Trying again could make it twice: the page says to look first.
 * - `failed`: the task was not made, for another reason.
 */
export type CreateTaskResult = {
  status: "created" | "changed" | "invalid" | "unknown" | "failed";
};

// After these the API may have made the task before the answer was lost.
const uncertainKinds: ReadonlySet<ApiErrorKind> = new Set([
  "network",
  "server",
  "invalid_response",
]);

/**
 * Makes a task at the bottom of a lane, and has the page read the board again:
 * the new card, the lanes' counts and the board's version come from the API.
 * No version is sent: a task can be made on a board that changed meanwhile. A
 * missing session ends in sign-in.
 */
export async function createTaskAction(
  input: CreateTaskInput,
  locale: string,
): Promise<CreateTaskResult> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    const titleOnly = parsed.error.issues.every(
      ({ path }) => path.length === 1 && path[0] === "title",
    );
    return { status: titleOnly ? "invalid" : "failed" };
  }

  try {
    // `index` is left out: the API puts the task last (`null` is refused).
    await withAccessToken(
      (token) => createTask(token, parsed.data),
      localeOf(locale),
    );
  } catch (error) {
    // A redirect to sign-in is not the API's error, and goes on.
    if (!isApiError(error)) throw error;
    // Not after `invalid_response` either: what answered in a shape the app
    // does not read (a proxy's page, say) may answer a read the same way, and
    // the board would give way to the error page.
    if (staleKinds.has(error.kind)) refresh();
    if (error.kind === "conflict") return { status: "changed" };
    console.error("Creating a task failed.", error);
    return { status: uncertainKinds.has(error.kind) ? "unknown" : "failed" };
  }
  refresh();
  return { status: "created" };
}
