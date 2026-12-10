import "server-only";

import { cache } from "react";

import type { Task } from "@/lib/task/schema";
import { taskIdOf } from "@/lib/task/url";

import { isApiError } from "../api/errors";
import { getTask } from "../api/tasks";
import { withAccessToken } from "../session/with-access-token";

/**
 * One of the signed-in user's tasks, as the address names it, or null: for a
 * value that cannot be an id (the API is not asked), for a task that does not
 * exist and for another user's. Any other failure is thrown.
 */
export const getMyTask = cache(async (value: string): Promise<Task | null> => {
  const taskId = taskIdOf(value);
  if (taskId === null) return null;
  try {
    return await withAccessToken((token) => getTask(token, taskId));
  } catch (error) {
    if (isApiError(error) && error.kind === "not_found") return null;
    throw error;
  }
});
