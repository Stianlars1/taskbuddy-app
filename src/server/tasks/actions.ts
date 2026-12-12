"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { z } from "zod";

import { routing } from "@/i18n/routing";
import {
  taskChangesSchema,
  type TaskValues,
  taskValuesOf,
} from "@/lib/task/edit";
import type { Task } from "@/lib/task/schema";

import { getBoard, isBoardId, moveBoardCard } from "../api/boards";
import { isApiError } from "../api/errors";
import { patchTask } from "../api/tasks";
import { withAccessToken } from "../session/with-access-token";

// Anyone can call this with anything: the input is checked here, and the API
// checks again that the task and the board are the caller's.

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const saveSchema = z.strictObject({
  taskId: id,
  boardId: z.string().refine(isBoardId),
  /** Only the fields that changed: one left out is left as it is. */
  changes: taskChangesSchema,
  /** The lane to move the card to, when the status changed. */
  statusId: id.optional(),
});

export type SaveTaskInput = z.input<typeof saveSchema>;

/**
 * - `saved`: everything asked for is saved. `saved` holds the task's values as
 *   they now are: every field after a patch, the status after a move.
 * - `statusNotSaved`: the other fields are saved (in `saved`), the status is
 *   not: `changed` when the board was changed elsewhere twice while the card
 *   was moved, `failed` otherwise.
 * - `invalid`: nothing to save, or a value the API would not take; nothing
 *   was asked of it.
 * - `busy`: another change held the task twice in a row; nothing was saved.
 * - `tooLarge`: the API refused the size of the change; nothing was saved.
 * - `rejected`: the API did not take a value; nothing was saved.
 * - `notFound`: the task is gone, or not on this board any more.
 * - `failed`: nothing was saved, for another reason (the API away, say).
 *   Sending the same again is safe: a patch only sets values.
 */
export type SaveTaskResult =
  | { status: "saved"; saved: Partial<TaskValues> }
  | {
      status: "statusNotSaved";
      saved: Partial<TaskValues>;
      reason: "changed" | "failed";
    }
  | {
      status:
        "invalid" | "busy" | "tooLarge" | "rejected" | "notFound" | "failed";
    };

/** The locale of the sign-in page a missing session ends on. */
const localeOf = (locale: string) =>
  hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;

/** A patch, sent once more when another write held the task (TASK_BUSY). */
async function patchOnceMore(
  token: string,
  taskId: number,
  changes: z.output<typeof taskChangesSchema>,
): Promise<Task> {
  try {
    return await patchTask(token, taskId, changes);
  } catch (error) {
    if (!isApiError(error) || error.kind !== "conflict") throw error;
    return patchTask(token, taskId, changes);
  }
}

type Moved = "moved" | "notFound" | "changed";

/**
 * Moves the card to the bottom of the lane, on the board as it is now: the
 * board is read for its version and the lane's cards. A board changed between
 * the read and the move (409 BOARD_CHANGED) is read again once.
 */
async function moveToLane(
  token: string,
  boardId: string,
  taskId: number,
  statusId: number,
): Promise<Moved> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const board = await getBoard(token, boardId);
    const from = board.columns.find(({ cards }) =>
      cards.some((card) => card.id === taskId),
    );
    if (!from) return "notFound";
    if (from.statusId === statusId) return "moved";
    const to = board.columns.find((column) => column.statusId === statusId);
    // A status the board has no column for: the API would refuse it too.
    if (!to) return "notFound";
    try {
      await moveBoardCard(token, boardId, taskId, {
        statusId,
        index: to.cards.length,
        version: board.version,
      });
      return "moved";
    } catch (error) {
      if (!isApiError(error) || error.kind !== "conflict") throw error;
    }
  }
  return "changed";
}

/**
 * Saves what was edited in the task panel: the changed fields in one patch,
 * then the status as a move on the board. The page reads the board and the
 * task again after anything was saved. A missing session ends in sign-in.
 */
export async function saveTaskAction(
  input: SaveTaskInput,
  locale: string,
): Promise<SaveTaskResult> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const { taskId, boardId, changes, statusId } = parsed.data;
  const hasChanges = Object.keys(changes).length > 0;
  if (!hasChanges && statusId === undefined) return { status: "invalid" };

  return withAccessToken(async (token): Promise<SaveTaskResult> => {
    let saved: Partial<TaskValues> = {};
    if (hasChanges) {
      try {
        saved = taskValuesOf(await patchOnceMore(token, taskId, changes));
      } catch (error) {
        // A token the API does not take goes on to withAccessToken: sign-in.
        if (!isApiError(error) || error.kind === "unauthorized") throw error;
        // The error names the kind and the status, not the request or token.
        console.error("Saving a task failed.", error);
        if (error.kind === "not_found") {
          refresh();
          return { status: "notFound" };
        }
        if (error.kind === "conflict") return { status: "busy" };
        if (error.kind === "validation") return { status: "rejected" };
        if (error.status === 413) return { status: "tooLarge" };
        return { status: "failed" };
      }
    }

    if (statusId !== undefined) {
      let moved: Moved | "failed";
      try {
        moved = await moveToLane(token, boardId, taskId, statusId);
      } catch (error) {
        if (!isApiError(error) || error.kind === "unauthorized") throw error;
        console.error("Moving a task to another status failed.", error);
        moved = error.kind === "not_found" ? "notFound" : "failed";
      }
      if (moved === "notFound" && !hasChanges) {
        refresh();
        return { status: "notFound" };
      }
      if (moved !== "moved") {
        // Read again: the patch is saved, or the board is not as the page has it.
        refresh();
        const reason = moved === "changed" ? "changed" : "failed";
        return { status: "statusNotSaved", saved, reason };
      }
      saved = { ...saved, statusId };
    }

    refresh();
    return { status: "saved", saved };
  }, localeOf(locale));
}
