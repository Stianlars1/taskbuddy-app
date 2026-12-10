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

export type Ask = (query: string, signal: AbortSignal) => Promise<SearchAnswer>;

export type SearchController = {
  /** What is typed now. */
  type: (text: string) => void;
  /** Stops what is on its way; nothing more is shown. */
  stop: () => void;
};

/** After the last key, before a query is sent. */
export const debounceMs = 200;
/** After a 429, before the same query is sent again (once). */
export const retryMs = 600;

/**
 * Sends the query typed last, `debounceMs` after the last key, and shows only
 * its answer: a new key aborts the request on its way, and an answer that still
 * comes for an older query is dropped. A 429 (the API runs as many searches as
 * it takes) sends the latest query once more after `retryMs`; a second 429 is
 * shown as busy.
 */
export function searchController({
  ask,
  show,
}: {
  ask: Ask;
  show: (state: SearchState) => void;
}): SearchController {
  // Counts every key: an answer is shown only while its count is the last one.
  let turn = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let request: AbortController | null = null;
  let hits: Hit[] | null = null;
  let stopped = false;

  function cancel() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    request?.abort();
    request = null;
  }

  function settle(state: SearchState) {
    hits = state.kind === "found" ? state.hits : null;
    show(state);
  }

  async function send(query: string, mine: number, retried: boolean) {
    timer = null;
    const controller = new AbortController();
    request = controller;
    let answer: SearchAnswer;
    try {
      answer = await ask(query, controller.signal);
    } catch {
      // An abort is ours, and only happens for an older turn.
      answer = { status: "failed" };
    }
    if (mine !== turn || stopped || controller.signal.aborted) return;
    request = null;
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
