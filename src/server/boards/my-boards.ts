import "server-only";

import { notFound } from "next/navigation";
import { cache } from "react";

import type { Board, BoardSummary } from "@/lib/board/schema";

import { getBoard, getBoards } from "../api/boards";
import { isApiError } from "../api/errors";
import { withAccessToken } from "../session/with-access-token";

/** The signed-in user's boards. Asked once per render (sidebar and page). */
export const getMyBoards = cache((): Promise<BoardSummary[]> =>
  withAccessToken(getBoards),
);

// The API's ids are positive 64-bit numbers. Anything else in the address is a
// page that does not exist, and the API is not asked.
const boardIdPattern = /^[1-9]\d{0,17}$/;

/**
 * One of the signed-in user's boards, or the not-found page: for an id that
 * cannot be one, for a board that does not exist and for another user's.
 */
export const getMyBoard = cache(async (boardId: string): Promise<Board> => {
  if (!boardIdPattern.test(boardId)) notFound();
  try {
    return await withAccessToken((token) => getBoard(token, boardId));
  } catch (error) {
    if (isApiError(error) && error.kind === "not_found") notFound();
    throw error;
  }
});
