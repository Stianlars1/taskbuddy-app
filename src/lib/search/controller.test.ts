import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type Ask,
  debounceMs,
  retryMs,
  searchController,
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
    signal: AbortSignal;
    answer: (value: SearchAnswer) => void;
  }[] = [];
  const ask: Ask = (query, signal) =>
    new Promise((resolve) => calls.push({ query, signal, answer: resolve }));
  return { ask, calls };
}

function setup() {
  const { ask, calls } = pending();
  const states: SearchState[] = [];
  const controller = searchController({
    ask,
    show: (state) => states.push(state),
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

  it("aborts the request on its way, and never shows its late answer", async () => {
    const { controller, calls, last } = setup();
    controller.type("al");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("alpha");
    expect(calls[0].signal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(debounceMs);

    calls[1].answer({ status: "found", hits: [hitOf(1, "Alpha")] });
    await vi.runAllTimersAsync();
    // The older answer comes after the newer one.
    calls[0].answer({
      status: "found",
      hits: [hitOf(1, "Alpha"), hitOf(2, "Alpine")],
    });
    await vi.runAllTimersAsync();
    expect(last()).toEqual({
      kind: "found",
      query: "alpha",
      hits: [hitOf(1, "Alpha")],
    });
  });

  it("drops an older answer that comes while the newer is on its way", async () => {
    const { controller, calls, states } = setup();
    controller.type("al");
    await vi.advanceTimersByTimeAsync(debounceMs);
    controller.type("alp");
    await vi.advanceTimersByTimeAsync(debounceMs);
    calls[0].answer({ status: "found", hits: [hitOf(2, "Alpine")] });
    await vi.runAllTimersAsync();
    expect(states.some((state) => state.kind === "found")).toBe(false);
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

  it("shows a failure when asking throws", async () => {
    const states: SearchState[] = [];
    const controller = searchController({
      ask: () => Promise.reject(new TypeError("Failed to fetch")),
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
    controller.type("   ");
    expect(calls[0].signal.aborted).toBe(true);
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
    controller.stop();
    expect(calls[0].signal.aborted).toBe(true);
    const shown = states.length;
    calls[0].answer({ status: "found", hits: [hitOf(1, "Forside")] });
    controller.type("for");
    await vi.runAllTimersAsync();
    expect(states).toHaveLength(shown);
    expect(calls).toHaveLength(1);
  });
});
