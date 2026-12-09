import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";

import type { Board, BoardSummary } from "@/lib/board/schema";

import { getBoard, getBoards, isBoardId } from "../api/boards";
import { isApiError } from "../api/errors";
import { withAccessToken } from "../session/with-access-token";

/** The signed-in user's boards. Asked once per render (sidebar and page). */
export const getMyBoards = cache((): Promise<BoardSummary[]> =>
  withAccessToken(getBoards),
);

/**
 * One of the signed-in user's boards, or the not-found page: for an id that
 * cannot be one, for a board that does not exist and for another user's.
 */
export const getMyBoard = cache(async (boardId: string): Promise<Board> => {
  // An id that cannot be one: the API is not asked, and no token is read.
  if (!isBoardId(boardId)) notFound();
  try {
    return await withAccessToken((token) => getBoard(token, boardId));
  } catch (error) {
    if (isApiError(error) && error.kind === "not_found") notFound();
    throw error;
  }
});
