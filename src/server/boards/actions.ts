"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { z } from "zod";

import { routing } from "@/i18n/routing";

import { isBoardId, moveBoardCard } from "../api/boards";
import { type ApiErrorKind, isApiError } from "../api/errors";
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
      hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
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
