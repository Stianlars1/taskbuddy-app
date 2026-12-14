// The rules of the search palette that need no browser and no server: which
// text is a query, which board a hit opens on, which part of a title matched.

/** The longest query the API takes, in code points (SearchQuery.Q_MAX). */
export const maxQueryLength = 100;

// As the API reads a line of text (V2Text.line): no control characters, no
// line or paragraph separators, and no half of a surrogate pair.
const controlCharacter = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const loneSurrogate = /[\ud800-\udfff]/u;

/**
 * The query the API is asked for `text`, trimmed, or null when it would refuse
 * it or there is nothing to ask: empty or white space only, longer than 100
 * code points, or with a character a line cannot hold.
 */
export function queryOf(text: string): string | null {
  const query = text.trim();
  const length = Array.from(query).length;
  if (length < 1 || length > maxQueryLength) return null;
  if (controlCharacter.test(query) || loneSurrogate.test(query)) return null;
  return query;
}

/**
 * The board a hit opens on. The panel lives on a board's page and shows only a
 * task of that board, so a task on several boards needs one: the board the user
 * is on now when the task is on it (nothing moves under them), otherwise the
 * board with the lowest id (the API sorts `boardIds`, so it is the first; the
 * oldest board, which is the one an old task was most likely made on). A task
 * on no board has none, and cannot be opened from the palette.
 */
export function boardFor(
  boardIds: readonly number[],
  currentBoardId: number | null,
): number | null {
  if (currentBoardId !== null && boardIds.includes(currentBoardId)) {
    return currentBoardId;
  }
  return boardIds.length > 0 ? Math.min(...boardIds) : null;
}

/** The board in a path without its locale ("/boards/12"), or null. */
export function boardInPath(pathname: string): number | null {
  const match = /^\/boards\/([1-9]\d{0,15})(?:\/|$)/.exec(pathname);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

export type TitlePart = { text: string; match: boolean };

/**
 * The title cut where the query is found, ignoring case, for the palette to
 * mark. Only every place where the query is found in the title itself: a hit
 * found by its description or a tag has no part marked. When lower case does
 * not keep the title's length (a few letters, such as "İ", grow), the places
 * would not line up, and nothing is marked.
 */
export function titleParts(title: string, query: string): TitlePart[] {
  const needle = query.toLowerCase();
  const haystack = title.toLowerCase();
  if (!needle || haystack.length !== title.length) {
    return [{ text: title, match: false }];
  }
  const parts: TitlePart[] = [];
  let from = 0;
  for (
    let at = haystack.indexOf(needle);
    at !== -1;
    at = haystack.indexOf(needle, at + needle.length)
  ) {
    if (at > from) parts.push({ text: title.slice(from, at), match: false });
    parts.push({ text: title.slice(at, at + needle.length), match: true });
    from = at + needle.length;
  }
  if (from < title.length)
    parts.push({ text: title.slice(from), match: false });
  return parts.length > 0 ? parts : [{ text: title, match: false }];
}

export type SearchStatusCode =
  | "PENDING"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "ON_HOLD"
  | "CANCELLED"
  | "DELETED"
  | "CREATED";

/**
 * The API's statuses, by their fixed ids: the rows the V1 baseline migration
 * writes into `todo_statuses`, the same in every database. A search hit names
 * its status by id only.
 */
const statusById = new Map<number, SearchStatusCode>([
  [1, "PENDING"],
  [2, "IN_PROGRESS"],
  [3, "COMPLETED"],
  [4, "ON_HOLD"],
  [5, "CANCELLED"],
  [6, "DELETED"],
  [7, "CREATED"],
]);

/** The status's code, or null for an id the app does not know (or none). */
export function statusCodeOf(statusId: number | null): SearchStatusCode | null {
  return statusId === null ? null : (statusById.get(statusId) ?? null);
}
