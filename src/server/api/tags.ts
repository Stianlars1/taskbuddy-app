import "server-only";

import { z } from "zod";

import { idSchema, tagColorSchema } from "@/lib/board/schema";
import type { TagTone } from "@/lib/board/columns";

import { apiRequest } from "./client";

export const tagSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  /** The colour the user chose, or null: the app colours it from its name. */
  color: tagColorSchema,
  taskCount: z.number().int().nonnegative(),
});

export const tagSummariesSchema = z.array(tagSummarySchema);

export type TagSummary = z.output<typeof tagSummarySchema>;

/**
 * Every tag of the user's (`GET /api/v2/tags`), also one on no task (0), by
 * name ignoring case, each with how many of the user's tasks have it.
 */
export function getTags(accessToken: string): Promise<TagSummary[]> {
  return apiRequest({
    path: "/api/v2/tags",
    token: accessToken,
    schema: tagSummariesSchema,
  });
}

/**
 * What to change of a tag: a new name, a colour, or both. A key left out is
 * not changed; `color: null` goes back to the name's colour.
 */
export type TagChange = { name?: string; color?: TagTone | null };

/**
 * Renames or recolours one of the user's tags (`PATCH /api/v2/tags/{id}`) on
 * every board, and answers the tag as it then is. A name the user has on
 * another tag, in any case, is a conflict (409 TAG_NAME_TAKEN); a tag held by
 * another change is one too (409 TAG_BUSY). Another user's tag is not found.
 */
export function patchTag(
  accessToken: string,
  tagId: number,
  change: TagChange,
): Promise<TagSummary> {
  return apiRequest({
    method: "PATCH",
    path: `/api/v2/tags/${tagId}`,
    token: accessToken,
    body: change,
    schema: tagSummarySchema,
  });
}

/**
 * Deletes one of the user's tags (`DELETE /api/v2/tags/{id}`): it goes from
 * every task that had it, and the tasks stay. 204, no body.
 */
export async function deleteTag(
  accessToken: string,
  tagId: number,
): Promise<void> {
  await apiRequest({
    method: "DELETE",
    path: `/api/v2/tags/${tagId}`,
    token: accessToken,
    schema: z.null(),
  });
}
