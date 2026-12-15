"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { z } from "zod";

import { routing } from "@/i18n/routing";
import { idSchema } from "@/lib/board/schema";
import {
  type ChecklistItem,
  checklistChangeSchema,
} from "@/lib/task/checklist";

import { changeChecklist } from "../api/checklist";
import { isApiError } from "../api/errors";
import { withAccessToken } from "../session/with-access-token";

// Anyone can call this with anything: the input is checked here, and the API
// checks again that the task is the caller's.

const inputSchema = z.strictObject({
  taskId: idSchema.max(Number.MAX_SAFE_INTEGER),
  change: checklistChangeSchema,
});

export type ChecklistInput = z.input<typeof inputSchema>;

/**
 * - `saved`: the change is written; `items` is the whole checklist as it now is.
 * - `invalid`: a text the API would not take (empty, too long, a control
 *   character); nothing was asked of it.
 * - `full`: the checklist has 100 items already; nothing was added.
 * - `rejected`: the API did not take the change (an index past the end, say).
 * - `notFound`: the task, or the item, is gone.
 * - `failed`: nothing was written, as far as the page can tell (the API away).
 */
export type ChecklistResult =
  | { status: "saved"; items: ChecklistItem[] }
  | {
      status: "invalid" | "full" | "rejected" | "notFound" | "failed";
    };

/** The locale of the sign-in page a missing session ends on. */
const localeOf = (locale: string) =>
  hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;

/**
 * Writes one change to a task's checklist at once, and has the page read the
 * board and the task again, so the card's count follows. A missing session
 * ends in sign-in.
 */
export async function changeChecklistAction(
  input: ChecklistInput,
  locale: string,
): Promise<ChecklistResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { status: "invalid" };
  const { taskId, change } = parsed.data;

  return withAccessToken(async (token): Promise<ChecklistResult> => {
    try {
      const { items } = await changeChecklist(token, taskId, change);
      refresh();
      return { status: "saved", items };
    } catch (error) {
      // A token the API does not take goes on to withAccessToken: sign-in.
      if (!isApiError(error) || error.kind === "unauthorized") throw error;
      // The error names the kind and the status, not the request or token.
      console.error("Changing a checklist failed.", error);
      if (error.kind === "not_found") {
        refresh();
        return { status: "notFound" };
      }
      // The only 409 of these endpoints is CHECKLIST_FULL.
      if (error.kind === "conflict") return { status: "full" };
      if (error.kind === "validation") {
        // The list the page has is not the API's (an index past its end).
        refresh();
        return { status: "rejected" };
      }
      return { status: "failed" };
    }
  }, localeOf(locale));
}
