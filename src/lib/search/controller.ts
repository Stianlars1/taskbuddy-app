import { queryOf } from "./query";
import type { Hit, SearchAnswer } from "./schema";

// When the palette asks, and which answer it shows. No React and no fetch in
// here, so that the timing can be tested with fake timers (`vi.useFakeTimers`).

/** What the palette shows. `query` is the query the state is about. */
export type SearchState =
  /** Nothing to search for: nothing typed, or only white space. */
  | { kind: "idle" }
  /** Asked, or about to be. The hits of the query before stay until then. */
  | { kind: "loading"; query: string; hits: Hit[] | null }
  | { kind: "found"; query: string; hits: Hit[] }
  | { kind: "none"; query: string }
  /** The API was busy, also when asked again once. */
  | { kind: "busy"; query: string }
  | { kind: "unavailable"; query: string }
  | { kind: "failed"; query: string }
  | { kind: "signedOut" };

export type Ask = (query: string) => Promise<SearchAnswer>;

export type SearchController = {
  /** What is typed now. */
  type: (text: string) => void;
  /** Nothing more is asked or shown. */
  stop: () => void;
};

/**
 * The search on its way, if any: its end, whatever it is. Kept by whoever makes
 * the controllers, so that a palette opened again waits for the search of the
 * one before it.
 */
export type SearchLine = { current: Promise<unknown> | null };

/** After the last key, before a query is sent. */
export const debounceMs = 200;
/** After a 429, before the same query is sent again (once). */
export const retryMs = 600;
/**
 * A search with no answer by then is shown as failed, and the next one may go.
 * Most often the connection hangs: the API stops a search after 2 s. A server
 * that is very slow (it may renew the session first) can take longer, and then
 * trying again finds it.
 */
export const giveUpMs = 10_000;

/**
 * Sends the query typed last, `debounceMs` after the last key, and shows only
 * its answer: one for an older query is dropped. One search at a time: the API
 * runs one per user, so the latest query waits for the one on its way.
 *
 * A request on its way is never aborted. The gate may have renewed the session
 * for it, and then its answer is the only one that carries the new tokens to
 * the browser: the old refresh token is spent. After `giveUpMs` it is no longer
 * waited for, and may still be answered.
 *
 * A 429 (another tab's search, or as many searches as the API runs for all
 * users together) sends the latest query once more after `retryMs`; a second 429
 * is shown as busy.
 */
export function searchController({
  ask,
  show,
  line = { current: null },
}: {
  ask: Ask;
  show: (state: SearchState) => void;
  line?: SearchLine;
}): SearchController {
  // Counts every key: an answer is shown only while its count is the last one.
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let hits: Hit[] | null = null;
  let stopped = false;

  function cancel() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  }

  function settle(state: SearchState) {
    hits = state.kind === "found" ? state.hits : null;
    show(state);
  }

  /** Asks, as the search on its way. Never rejects, and ends in `giveUpMs`. */
  function askInLine(query: string): Promise<SearchAnswer> {
    const failed: SearchAnswer = { status: "failed" };
    const asked = new Promise<SearchAnswer>((resolve) => {
      const limit = setTimeout(() => resolve(failed), giveUpMs);
      // In an async function: an `ask` that throws is a failure too.
      void (async () => ask(query))()
        .catch(() => failed)
        .then((answer) => {
          clearTimeout(limit);
          resolve(answer);
        });
    }).then((answer) => {
      line.current = null;
      return answer;
    });
    line.current = asked;
    return asked;
  }

  async function send(query: string, mine: number, retried: boolean) {
    timer = null;
    // Several may wait here; only the query typed last goes on.
    while (line.current) await line.current;
    if (mine !== turn) return;
    const answer = await askInLine(query);
    if (mine !== turn) return;
    switch (answer.status) {
      case "found":
        return settle(
          answer.hits.length > 0
            ? { kind: "found", query, hits: answer.hits }
            : { kind: "none", query },
        );
      case "busy":
        if (!retried) {
          timer = setTimeout(() => void send(query, mine, true), retryMs);
          return;
        }
        return settle({ kind: "busy", query });
      case "unavailable":
        return settle({ kind: "unavailable", query });
      case "signedOut":
        return settle({ kind: "signedOut" });
      // `invalid` cannot come for a query that passed `queryOf`: it is the
      // route's answer to a request the palette never sends.
      case "invalid":
      case "failed":
        return settle({ kind: "failed", query });
    }
  }

  return {
    type(text) {
      if (stopped) return;
      turn += 1;
      cancel();
      const query = queryOf(text);
      if (query === null) return settle({ kind: "idle" });
      const mine = turn;
      show({ kind: "loading", query, hits });
      timer = setTimeout(() => void send(query, mine, false), debounceMs);
    },
    stop() {
      stopped = true;
      turn += 1;
      cancel();
    },
  };
}
