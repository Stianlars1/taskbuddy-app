import "server-only";

import { z } from "zod";

import { apiRequest } from "./client";

export const tagSummariesSchema = z.array(
  z.object({ name: z.string(), taskCount: z.number().int().nonnegative() }),
);

/**
 * The tags on the user's own tasks (`GET /api/v2/tags`), every status, sorted
 * by name ignoring case, each with how many of the tasks have it.
 */
export function getTags(
  accessToken: string,
): Promise<z.output<typeof tagSummariesSchema>> {
  return apiRequest({
    path: "/api/v2/tags",
    token: accessToken,
    schema: tagSummariesSchema,
  });
}
