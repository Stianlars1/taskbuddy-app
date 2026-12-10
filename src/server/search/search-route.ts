import "server-only";

import type { NextRequest } from "next/server";
import { z } from "zod";

import { boardTimeZone } from "@/lib/board/time-zone";
import { dueState, formatDay, todayIn } from "@/lib/date/calendar";
import { queryOf, statusCodeOf } from "@/lib/search/query";
import type { ApiHit, Hit, SearchAnswer } from "@/lib/search/schema";

import { getBoards } from "../api/boards";
import { isApiError } from "../api/errors";
import { searchTasks } from "../api/search";
import { readSession } from "../session/cookies";

// The palette's way to the API: a route of the app, not a server action. Next
// runs a page's server actions one at a time and cannot stop one, so a slow
// search would hold back the next one (and a card being moved). A fetch can be
// aborted when a newer key comes. The access token stays here, on the server,
// as for every other call to the API.

/** More than any query takes (100 code points as JSON), far less than a body could be. */
const maxBodyBytes = 2048;

const bodySchema = z.strictObject({ q: z.string() });

function answer(status: number, body: SearchAnswer): Response {
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

/** The body as text, or null when it is longer than `maxBodyBytes`. */
async function readCapped(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBodyBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * The query a request asks for, or the answer that refuses it. Only the
 * palette, on this site, sends one: a request from another site is refused
 * when the browser says so (`Sec-Fetch-Site`), and one that is not JSON is too.
 * A cross-site page cannot send JSON without the browser asking first (CORS),
 * which this route never allows.
 */
async function queryIn(request: NextRequest): Promise<string | Response> {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin") {
    return answer(403, { status: "failed" });
  }
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json(\s*;|$)/i.test(type)) {
    return answer(415, { status: "invalid" });
  }
  const text = await readCapped(request);
  if (text === null) return answer(413, { status: "invalid" });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return answer(400, { status: "invalid" });
  }
  const parsed = bodySchema.safeParse(body);
  const query = parsed.success ? queryOf(parsed.data.q) : null;
  return query ?? answer(400, { status: "invalid" });
}

function hitOf(
  hit: ApiHit,
  names: ReadonlyMap<number, string>,
  locale: string,
  today: string,
): Hit {
  const status = statusCodeOf(hit.statusId);
  return {
    id: hit.id,
    title: hit.title,
    status,
    // A board the list does not have (made a moment ago) has no name to show,
    // and is still the task's: it keeps its id, with an empty name.
    boards: hit.boardIds.map((id) => ({ id, name: names.get(id) ?? "" })),
    priority: hit.priority,
    due: hit.dueDate
      ? {
          label: formatDay(hit.dueDate, locale, today),
          // As on the board: a done task is never late.
          state: status === "COMPLETED" ? "done" : dueState(hit.dueDate, today),
        }
      : null,
    tags: hit.tags,
  };
}

/**
 * `POST /<locale>/task-search` with `{ "q": "..." }`: the hits of the API's
 * search, with their boards' names and the due date as the board writes it.
 * The answer's `status` says what happened (`SearchAnswer`); the HTTP status
 * says the same to whatever reads only that.
 */
export async function searchRoute(
  request: NextRequest,
  locale: string,
): Promise<Response> {
  const query = await queryIn(request);
  if (query instanceof Response) return query;

  // The proxy has refreshed an access token that had run out, as for a page.
  const { accessToken } = readSession(request.cookies);
  if (!accessToken) return answer(401, { status: "signedOut" });

  const [found, boards] = await Promise.allSettled([
    searchTasks(accessToken, query),
    getBoards(accessToken),
  ]);
  const failure =
    found.status === "rejected"
      ? found.reason
      : boards.status === "rejected"
        ? boards.reason
        : null;
  if (found.status === "rejected" || boards.status === "rejected") {
    if (!isApiError(failure)) throw failure;
    if (failure.kind === "unauthorized") {
      return answer(401, { status: "signedOut" });
    }
    // Read from the search's own error: the boards list has no such answers.
    if (found.status === "rejected" && isApiError(found.reason)) {
      if (found.reason.status === 429) return answer(429, { status: "busy" });
      if (found.reason.status === 503) {
        return answer(503, { status: "unavailable" });
      }
    }
    // The message names the kind and the HTTP status: never the query, which
    // is the user's own words, nor the token.
    console.error(`Search failed. ${failure.message}`);
    return answer(502, { status: "failed" });
  }

  const names = new Map(boards.value.map(({ id, name }) => [id, name]));
  const today = todayIn(boardTimeZone);
  return answer(200, {
    status: "found",
    hits: found.value.map((hit) => hitOf(hit, names, locale, today)),
  });
}
