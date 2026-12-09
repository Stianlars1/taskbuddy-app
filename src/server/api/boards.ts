import "server-only";

import {
  type Board,
  type BoardSummary,
  boardSchema,
  boardSummariesSchema,
} from "@/lib/board/schema";

import { apiRequest } from "./client";
import { ApiError } from "./errors";

/** The user's boards. */
export function getBoards(accessToken: string): Promise<BoardSummary[]> {
  return apiRequest({
    path: "/api/v2/boards",
    token: accessToken,
    schema: boardSummariesSchema,
  });
}

// The API's ids are positive 64-bit numbers. Anything else is no board, and
// never goes into the address.
const boardIdPattern = /^[1-9]\d{0,17}$/;

/** True for text that can be a board's id. */
export function isBoardId(text: string): boolean {
  return boardIdPattern.test(text);
}

/**
 * One board with its columns and cards. Another user's board, like one that
 * does not exist or an id that cannot be one, gives `not_found`.
 */
export async function getBoard(
  accessToken: string,
  boardId: string,
): Promise<Board> {
  if (!isBoardId(boardId)) throw new ApiError("not_found");
  return apiRequest({
    path: `/api/v2/boards/${boardId}`,
    token: accessToken,
    schema: boardSchema,
  });
}

export type CardPlace = {
  /** The status of the column the card goes to. */
  statusId: number;
  /** Its place in that column, counted without the card. */
  index: number;
  /** The board's version the move was made on. */
  version: number;
};

/**
 * Moves a card to a place on its board, and gives the board after the move. A
 * version that is no longer the board's gives `conflict` (BOARD_CHANGED); an
 * index or status the API does not take gives `validation`.
 */
export async function moveBoardCard(
  accessToken: string,
  boardId: string,
  cardId: number,
  place: CardPlace,
): Promise<Board> {
  if (!isBoardId(boardId) || !isBoardId(String(cardId))) {
    throw new ApiError("not_found");
  }
  return apiRequest({
    path: `/api/v2/boards/${boardId}/cards/${cardId}/position`,
    method: "PUT",
    token: accessToken,
    body: place,
    schema: boardSchema,
  });
}
