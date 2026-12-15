"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { z } from "zod";

import { routing } from "@/i18n/routing";
import type { Board, Column } from "@/lib/board/schema";

import { getBoard, isBoardId, moveBoardCard } from "../api/boards";
import { isApiError } from "../api/errors";
import { withAccessToken } from "../session/with-access-token";

// Delete in the task panel moves the task to the bin (DELETED) with the board's
// own move, and Undo moves it back to where it was on this board. Nothing is
// deleted for good. The bin has no lane on the board, so Undo is the way back.
//
// Anyone can call these with anything: the input is checked here, and the API
// checks again that the board and the card are the caller's.

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const index = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

const deleteSchema = z.strictObject({
  taskId: id,
  boardId: z.string().refine(isBoardId),
});

const restoreSchema = z.strictObject({
  taskId: id,
  boardId: z.string().refine(isBoardId),
  /** Where the task was before it was deleted: its status and its place. */
  statusId: id,
  index,
});

export type DeleteTaskInput = z.input<typeof deleteSchema>;
export type RestoreTaskInput = z.input<typeof restoreSchema>;

/** A task's place on a board: its column and its index there. */
export type TaskPlace = { statusId: number; index: number };

/**
 * - `deleted`: the task is in the bin; `from` is where it was, for Undo.
 * - `changed`: the board was changed elsewhere twice while the task was moved,
 *   or the task is in the bin already; nothing was moved.
 * - `notFound`: the task is not on this board (any more).
 * - `failed`: nothing was moved, as far as the page can tell.
 */
export type DeleteTaskResult =
  | { status: "deleted"; from: TaskPlace }
  | { status: "changed" | "notFound" | "failed" };

/**
 * - `restored`: the task is back where it was (or as near as the column now
 *   allows), or was back there already.
 * - `moved`: the task was taken out of the bin elsewhere meanwhile, and is
 *   left where it is.
 * - `changed`, `notFound`, `failed`: as for a delete; nothing was moved.
 */
export type RestoreTaskResult = {
  status: "restored" | "moved" | "changed" | "notFound" | "failed";
};

/** The locale of the sign-in page a missing session ends on. */
const localeOf = (locale: string) =>
  hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;

const binCode = "DELETED";

const columnOf = (board: Board, taskId: number): Column | undefined =>
  board.columns.find(({ cards }) => cards.some(({ id }) => id === taskId));

type Step<T> =
  /** Move the card there, then answer `then`. */
  | { move: TaskPlace; then: T }
  /** Answer this without a move. */
  | { answer: T };

/**
 * Reads the board, asks `plan` what to do with the card on it, and makes the
 * move on that version of the board. A board changed between the read and the
 * move (409 BOARD_CHANGED) is read again once; after the second, `changed`.
 */
async function moveOnBoard<T>(
  token: string,
  boardId: string,
  taskId: number,
  plan: (board: Board) => Step<T>,
): Promise<T | "changed"> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const board = await getBoard(token, boardId);
    const step = plan(board);
    if ("answer" in step) return step.answer;
    try {
      await moveBoardCard(token, boardId, taskId, {
        ...step.move,
        version: board.version,
      });
      return step.then;
    } catch (error) {
      // The move's only 409 is BOARD_CHANGED (a lock not granted included).
      if (!isApiError(error) || error.kind !== "conflict") throw error;
    }
  }
  return "changed";
}

/**
 * Moves the task to the bottom of the bin, on the board as it is now, and
 * says where it was. The page reads the board again after it.
 */
export async function deleteTaskAction(
  input: DeleteTaskInput,
  locale: string,
): Promise<DeleteTaskResult> {
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return { status: "failed" };
  const { taskId, boardId } = parsed.data;

  return withAccessToken(async (token): Promise<DeleteTaskResult> => {
    try {
      const result = await moveOnBoard<DeleteTaskResult>(
        token,
        boardId,
        taskId,
        (board): Step<DeleteTaskResult> => {
          const from = columnOf(board, taskId);
          if (!from) return { answer: { status: "notFound" } };
          const bin = board.columns.find(({ code }) => code === binCode);
          // A board without a bin: the API would have no place to move it to.
          if (!bin) return { answer: { status: "failed" } };
          if (from.statusId === bin.statusId) {
            return { answer: { status: "changed" } };
          }
          const at = from.cards.findIndex(({ id }) => id === taskId);
          return {
            move: { statusId: bin.statusId, index: bin.cards.length },
            then: {
              status: "deleted",
              from: { statusId: from.statusId, index: at },
            },
          };
        },
      );
      if (result === "changed") {
        refresh();
        return { status: "changed" };
      }
      if (result.status !== "failed") refresh();
      return result;
    } catch (error) {
      // A token the API does not take goes on to withAccessToken: sign-in.
      if (!isApiError(error) || error.kind === "unauthorized") throw error;
      // The error names the kind and the status, not the request or token.
      console.error("Moving a task to the bin failed.", error);
      if (error.kind === "not_found") {
        refresh();
        return { status: "notFound" };
      }
      return { status: "failed" };
    }
  }, localeOf(locale));
}

/**
 * Undo of a delete: moves the task out of the bin, back to the status and the
 * place it had on this board (the column's end, when it has fewer cards now).
 * The page reads the board again after it.
 */
export async function restoreTaskAction(
  input: RestoreTaskInput,
  locale: string,
): Promise<RestoreTaskResult> {
  const parsed = restoreSchema.safeParse(input);
  if (!parsed.success) return { status: "failed" };
  const { taskId, boardId, statusId, index } = parsed.data;

  return withAccessToken(async (token): Promise<RestoreTaskResult> => {
    try {
      const result = await moveOnBoard<RestoreTaskResult>(
        token,
        boardId,
        taskId,
        (board): Step<RestoreTaskResult> => {
          const at = columnOf(board, taskId);
          if (!at) return { answer: { status: "notFound" } };
          // Undo pressed again after it went through: nothing more to do.
          if (at.statusId === statusId) {
            return { answer: { status: "restored" } };
          }
          if (at.code !== binCode) return { answer: { status: "moved" } };
          const to = board.columns.find((one) => one.statusId === statusId);
          if (!to) return { answer: { status: "failed" } };
          return {
            move: { statusId, index: Math.min(index, to.cards.length) },
            then: { status: "restored" },
          };
        },
      );
      const status = result === "changed" ? "changed" : result.status;
      if (status !== "failed") refresh();
      return { status };
    } catch (error) {
      if (!isApiError(error) || error.kind === "unauthorized") throw error;
      console.error("Moving a task out of the bin failed.", error);
      if (error.kind === "not_found") {
        refresh();
        return { status: "notFound" };
      }
      return { status: "failed" };
    }
  }, localeOf(locale));
}
