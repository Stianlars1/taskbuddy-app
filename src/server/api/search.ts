import "server-only";

import { type ApiHit, apiHitsSchema } from "@/lib/search/schema";

import { apiRequest } from "./client";

/**
 * The user's tasks whose title, description, rich text or a tag name holds
 * `query` (`GET /api/v2/search`): every board and none, every status but
 * DELETED, title hits first, at most 20. The query must be one `queryOf`
 * takes; the API refuses others with `validation`. While the API runs as many
 * searches as it takes the error has status 429 (SEARCH_BUSY, kind `refused`);
 * a search that took too long has 503 (SEARCH_UNAVAILABLE, kind `server`).
 */
export function searchTasks(
  accessToken: string,
  query: string,
): Promise<ApiHit[]> {
  return apiRequest({
    path: `/api/v2/search?${new URLSearchParams({ q: query })}`,
    token: accessToken,
    schema: apiHitsSchema,
  });
}
