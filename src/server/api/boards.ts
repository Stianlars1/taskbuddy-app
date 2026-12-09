import "server-only";

import {
  type Board,
  type BoardSummary,
  boardSchema,
  boardSummariesSchema,
} from "@/lib/board/schema";

import { apiRequest } from "./client";

/** The user's boards. */
export function getBoards(accessToken: string): Promise<BoardSummary[]> {
  return apiRequest({
    path: "/api/v2/boards",
    token: accessToken,
    schema: boardSummariesSchema,
  });
}

/**
 * One board with its columns and cards. Another user's board, like one that
 * does not exist, gives `not_found`. The id is checked by the caller.
 */
export function getBoard(accessToken: string, boardId: string): Promise<Board> {
  return apiRequest({
    path: `/api/v2/boards/${boardId}`,
    token: accessToken,
    schema: boardSchema,
  });
}
