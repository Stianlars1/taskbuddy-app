import "server-only";

import {
  type ChecklistAnswer,
  checklistSchema,
  type ChecklistChange,
} from "@/lib/task/checklist";

import { apiRequest } from "./client";
import { ApiError } from "./errors";

// A task's checklist (/api/v2/tasks/{taskId}/checklist). Every endpoint
// answers the whole checklist as it is after the request. Another user's task,
// or an item that is not on the task, is `not_found`; a body the API does not
// take is `validation`; an item past the 100th is `conflict` (CHECKLIST_FULL).
// Nothing is changed by a request that fails.

/** Only an id the address can hold as it is: never `NaN` or `1e21`. */
const isId = (id: number) => Number.isSafeInteger(id) && id > 0;

/**
 * Makes `change` to the task's checklist, and gives the checklist as it then
 * is. An add goes last.
 */
export function changeChecklist(
  accessToken: string,
  taskId: number,
  change: ChecklistChange,
): Promise<ChecklistAnswer> {
  const itemId = change.kind === "add" ? null : change.itemId;
  if (!isId(taskId) || (itemId !== null && !isId(itemId))) {
    return Promise.reject(new ApiError("not_found"));
  }
  const list = `/api/v2/tasks/${taskId}/checklist` as const;
  const item = `${list}/${itemId}` as const;
  type Request = {
    path: `/${string}`;
    method: "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
  };
  const request = ((): Request => {
    switch (change.kind) {
      case "add":
        return { path: list, method: "POST", body: { text: change.text } };
      case "tick":
        return { path: item, method: "PATCH", body: { done: change.done } };
      case "rename":
        return { path: item, method: "PATCH", body: { text: change.text } };
      case "move":
        return {
          path: `${item}/position`,
          method: "PUT",
          body: { index: change.index },
        };
      case "remove":
        return { path: item, method: "DELETE" };
    }
  })();
  return apiRequest({
    ...request,
    token: accessToken,
    schema: checklistSchema,
  });
}
