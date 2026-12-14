import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type Ask,
  debounceMs,
  giveUpMs,
  retryMs,
  searchController,
  type SearchLine,
  type SearchState,
} from "./controller";
import type { Hit, SearchAnswer } from "./schema";

const hitOf = (id: number, title: string): Hit => ({
  id,
  title,
  status: "CREATED",
  boards: [{ id: 1, name: "Launch" }],
  priority: null,
  due: null,
  tags: [],
});

/** An `ask` whose answers the test gives, one per request, in any order. */
function pending() {
  const calls: {
    query: string;
    answer: (value: SearchAnswer) => void;
  }[] = [];
  const ask: Ask = (query) =>
    new Promise((resolve) => calls.push({ query, answer: resolve }));
  return { ask, calls };
}

function setup(line?: SearchLine) {
  const { ask, calls } = pending();
  const states: SearchState[] = [];
  const controller = searchController({
    ask,
    show: (state) => states.push(state),
    line,
  });
  return { controller, calls, states, last: () => states.at(-1) };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("searchController", () => {
  it("asks once, for what was typed last, after the pause", async () => {
    const { controller, calls, last } = setup();
    controller.type("f");
    controller.type("fo");
    controller.type("fors");
    expect(last()).toEqual({ kind: "loading", query: "fors", hits: null });
    await vi.advanceTimersByTimeAsync(debounceMs - 1);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map(({ query }) => query)).toEqual(["fors"]);

    calls[0].answer({ status: "found", hits: [hitOf(1, "Forside")] });
    await vi.runAllTimersAsync();
    expect(last()).toEqual({
      kind: "found",
      query: "fors",
      hits: [hitOf(1, "Forside")],
    });
  });

  it("has one search on its way, and the latest query waits for it", async () => {
    const { controller, calls, last } = setup();
    controller.type("al");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("alph");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("alpha");
    await vi.advanceTimersByTimeAsync(debounceMs);
    expect(calls.map(({ query }) => query)).toEqual(["al"]);

    // Its answer is for an older query: not shown, and "alph" is skipped.
    calls[0].answer({
      status: "found",
      hits: [hitOf(1, "Alpha"), hitOf(2, "Alpine")],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toEqual({ kind: "loading", query: "alpha", hits: null });
    expect(calls.map(({ query }) => query)).toEqual(["al", "alpha"]);
    calls[1].answer({ status: "found", hits: [hitOf(1, "Alpha")] });
    await vi.runAllTimersAsync();
    expect(last()).toEqual({
      kind: "found",
      query: "alpha",
      hits: [hitOf(1, "Alpha")],
    });
  });

  it("drops an older answer that comes before the newer query is sent", async () => {
    const { controller, calls, states } = setup();
    controller.type("al");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("alp");
    calls[0].answer({ status: "found", hits: [hitOf(2, "Alpine")] });
    await vi.runAllTimersAsync();
    expect(states.some((state) => state.kind === "found")).toBe(false);
    expect(calls.map(({ query }) => query)).toEqual(["al", "alp"]);
  });

  it("waits for the search of the palette before it, and not for its answer's sake", async () => {
    const line: SearchLine = { current: null };
    const first = setup(line);
    first.controller.type("slow");
    await vi.advanceTimersByTimeAsync(debounceMs);
    first.controller.stop();

    const second = setup(line);
    second.controller.type("fast");
    await vi.advanceTimersByTimeAsync(debounceMs);
    expect(second.calls).toHaveLength(0);
    first.calls[0].answer({ status: "found", hits: [hitOf(1, "Slow")] });
    await vi.advanceTimersByTimeAsync(0);
    expect(second.calls.map(({ query }) => query)).toEqual(["fast"]);
    expect(second.last()).toEqual({
      kind: "loading",
      query: "fast",
      hits: null,
    });
  });

  it("gives up on a search that gets no answer, and sends the next", async () => {
    const { controller, calls, last } = setup();
    controller.type("lost");
    await vi.advanceTimersByTimeAsync(debounceMs + giveUpMs);
    expect(last()).toEqual({ kind: "failed", query: "lost" });

    controller.type("lost again");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("next");
    await vi.advanceTimersByTimeAsync(giveUpMs);
    expect(calls.map(({ query }) => query)).toEqual([
      "lost",
      "lost again",
      "next",
    ]);
    // The first answer after all: nobody asks for it any more.
    calls[0].answer({ status: "found", hits: [hitOf(1, "Lost")] });
    await vi.advanceTimersByTimeAsync(0);
    expect(last()).toEqual({ kind: "loading", query: "next", hits: null });
  });

  it("keeps the hits it shows while it asks for the next query", async () => {
    const { controller, calls, last } = setup();
    controller.type("fo");
    await vi.advanceTimersByTimeAsync(debounceMs);
    calls[0].answer({ status: "found", hits: [hitOf(1, "Forside")] });
    await vi.runAllTimersAsync();
    controller.type("for");
    expect(last()).toEqual({
      kind: "loading",
      query: "for",
      hits: [hitOf(1, "Forside")],
    });
  });

  it("sends the latest query once more after a 429, and shows its answer", async () => {
    const { controller, calls, last } = setup();
    controller.type("press");
    await vi.advanceTimersByTimeAsync(debounceMs);
    calls[0].answer({ status: "busy" });
    await vi.advanceTimersByTimeAsync(retryMs - 1);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map(({ query }) => query)).toEqual(["press", "press"]);
    calls[1].answer({ status: "found", hits: [] });
    await vi.runAllTimersAsync();
    expect(last()).toEqual({ kind: "none", query: "press" });
  });

  it("says busy when the second try is a 429 too, and asks no third time", async () => {
    const { controller, calls, last } = setup();
    controller.type("press");
    await vi.advanceTimersByTimeAsync(debounceMs);
    calls[0].answer({ status: "busy" });
    await vi.advanceTimersByTimeAsync(retryMs);
    calls[1].answer({ status: "busy" });
    await vi.runAllTimersAsync();
    expect(calls).toHaveLength(2);
    expect(last()).toEqual({ kind: "busy", query: "press" });
  });

  it("does not send again a query that a new key replaced during the wait", async () => {
    const { controller, calls } = setup();
    controller.type("press");
    await vi.advanceTimersByTimeAsync(debounceMs);
    calls[0].answer({ status: "busy" });
    await vi.advanceTimersByTimeAsync(retryMs / 2);
    controller.type("pressure");
    await vi.runAllTimersAsync();
    expect(calls.map(({ query }) => query)).toEqual(["press", "pressure"]);
  });

  it.each([
    [{ status: "unavailable" }, { kind: "unavailable", query: "x" }],
    [{ status: "failed" }, { kind: "failed", query: "x" }],
    [{ status: "invalid" }, { kind: "failed", query: "x" }],
    [{ status: "signedOut" }, { kind: "signedOut" }],
  ] as const)("shows %o as %o", async (answer, state) => {
    const { controller, calls, last } = setup();
    controller.type("x");
    await vi.advanceTimersByTimeAsync(debounceMs);
    calls[0].answer(answer);
    await vi.runAllTimersAsync();
    expect(last()).toEqual(state);
  });

  it.each([
    () => Promise.reject(new TypeError("Failed to fetch")),
    () => {
      throw new TypeError("Failed to fetch");
    },
  ])("shows a failure when asking throws (%#)", async (ask) => {
    const states: SearchState[] = [];
    const controller = searchController({
      ask,
      show: (state) => states.push(state),
    });
    controller.type("x");
    await vi.runAllTimersAsync();
    expect(states.at(-1)).toEqual({ kind: "failed", query: "x" });
  });

  it("asks nothing for white space, and forgets what was on its way", async () => {
    const { controller, calls, last } = setup();
    controller.type("fo");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("for");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("   ");
    expect(last()).toEqual({ kind: "idle" });
    calls[0].answer({ status: "found", hits: [hitOf(1, "Forside")] });
    await vi.runAllTimersAsync();
    expect(last()).toEqual({ kind: "idle" });
    expect(calls).toHaveLength(1);
  });

  it("shows nothing more once stopped (the palette closed)", async () => {
    const { controller, calls, states } = setup();
    controller.type("fo");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("for");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.stop();
    const shown = states.length;
    calls[0].answer({ status: "found", hits: [hitOf(1, "Forside")] });
    controller.type("fors");
    await vi.runAllTimersAsync();
    expect(states).toHaveLength(shown);
    expect(calls).toHaveLength(1);
  });
});
