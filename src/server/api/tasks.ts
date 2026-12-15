import "server-only";

import { z } from "zod";

import type { TaskChanges } from "@/lib/task/edit";
import { type Task, taskSchema } from "@/lib/task/schema";

import { apiRequest } from "./client";
import { ApiError } from "./errors";

export type NewTask = {
  boardId: number;
  /** The status of the column the task goes into, at the bottom. */
  statusId: number;
  title: string;
};

// The API answers with the task and the board as they are now. The page reads
// the board again for itself, so only the new task's id has to be there: a
// card field the app does not know yet cannot make a task that was made look
// like one that failed.
const createdSchema = z.object({
  task: z.object({ id: z.number().int().positive() }),
});

/**
 * Makes a task at the bottom of a column of one of the user's boards. With no
 * `index` the API puts it last (`index: null` is refused). A board that is not
 * the user's gives `not_found`; a status or title the API does not take gives
 * `validation`; a board held too long by another change gives `conflict`
 * (BOARD_CHANGED), and nothing is made.
 */
export function createTask(
  accessToken: string,
  task: NewTask,
): Promise<z.output<typeof createdSchema>> {
  return apiRequest({
    path: "/api/v2/tasks",
    method: "POST",
    token: accessToken,
    body: task,
    schema: createdSchema,
  });
}

/**
 * One task with everything about it but its files' contents. Another user's
 * task, like one that does not exist, gives `not_found`.
 */
export function getTask(accessToken: string, taskId: number): Promise<Task> {
  return apiRequest({
    path: `/api/v2/tasks/${taskId}`,
    token: accessToken,
    schema: taskSchema,
  });
}

const changeKeys = [
  "title",
  "dueDate",
  "priority",
  "assigneeId",
  "tags",
  "content",
  "description",
] as const;

/**
 * Changes the fields in `changes`, and gives the task as it then is. Only the
 * keys that are there are sent: a key with `undefined` is left out, so it is
 * not mistaken for one to remove. Another user's task gives `not_found`; a
 * value the API does not take `validation`; a body over its limit `refused`
 * (HTTP 413); a task another write holds `conflict` (TASK_BUSY), and nothing
 * is changed.
 */
export function patchTask(
  accessToken: string,
  taskId: number,
  changes: TaskChanges,
): Promise<Task> {
  // Only an id the address can hold as it is: never `NaN` or `1e21`.
  if (!Number.isSafeInteger(taskId) || taskId < 1) {
    return Promise.reject(new ApiError("not_found"));
  }
  const body: Record<string, unknown> = {};
  for (const key of changeKeys) {
    if (changes[key] !== undefined) body[key] = changes[key];
  }
  return apiRequest({
    path: `/api/v2/tasks/${taskId}`,
    method: "PATCH",
    token: accessToken,
    body,
    schema: taskSchema,
  });
}
