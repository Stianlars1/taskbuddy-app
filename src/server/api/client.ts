import "server-only";

import { STATUS_CODES } from "node:http";

import type { z } from "zod";

import { ApiError, type ApiErrorKind } from "./errors";

// The only place in the app that calls the TaskBuddy API. It imports nothing
// from Next, so the proxy can use it as well as Server Components and actions.

const timeoutMs = 10_000;
const maxServerMessageLength = 300;

type ApiRequest<Schema extends z.ZodType> = {
  /** Path on the API, starting with a slash: "/api/auth/sign-in". */
  path: `/${string}`;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as they are, in place of `body`: a picture's bytes. */
  bytes?: { data: Uint8Array<ArrayBuffer>; contentType: string };
  /** Access token, sent as a Bearer token. */
  token?: string;
  /** The shape a 2xx answer must have. An empty 204 is read as `null`. */
  schema: Schema;
  /** How long to wait for the answer. Default 10 s. */
  timeoutMs?: number;
};

const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];

/** The API's address for this deployment, or a typed error when it has none. */
export function apiBaseUrl(): URL {
  const value = (process.env.API_BASE_URL ?? "").trim();
  // The URL parser drops a newline and encodes a space, so it would make an
  // address out of a slip. A query or a fragment has no place in a base.
  const url = /[\s?#]/.test(value) ? null : URL.parse(value);
  if (!url) throw new ApiError("not_configured");

  // Passwords and tokens go to this address: never in plain text over a network.
  const safe =
    url.protocol === "https:" ||
    (url.protocol === "http:" && loopbackHosts.includes(url.hostname));
  // `fetch` refuses an address with a user name, and repeats it in its error.
  if (!safe || url.username || url.password) {
    throw new ApiError("not_configured");
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url;
}

function kindOf(status: number): ApiErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "validation";
  if (status >= 500) return "server";
  return "refused";
}

const httpPhrases = new Set(
  Object.values(STATUS_CODES).map((phrase) => phrase?.toLowerCase()),
);

/** A v2 error's name (`INCORRECT_PASSWORD`): upper-case words, nothing else. */
const codePattern = /^[A-Z][A-Z0-9_]{0,63}$/;
const asCode = (value: unknown) =>
  typeof value === "string" && codePattern.test(value) ? value : undefined;

/** What a v2 error body names: `{ code, data: { reason } }`. */
function namesIn(body: unknown): { code?: string; reason?: string } {
  if (typeof body !== "object" || body === null) return {};
  const { code, data } = body as Record<string, unknown>;
  const reason =
    typeof data === "object" && data !== null
      ? (data as Record<string, unknown>).reason
      : undefined;
  return { code: asCode(code), reason: asCode(reason) };
}

/** The text in a JSON error body, whichever of the known shapes it has. */
function messageIn(body: unknown): unknown {
  if (typeof body !== "object" || body === null) return undefined;
  const { message, error, status } = body as Record<string, unknown>;
  if (message) return message;
  // Spring's default body: { timestamp, status, error, path }. Its `error` is
  // the name of the status ("Forbidden"), not something written for people.
  return typeof status === "number" ? undefined : error;
}

/**
 * The passwords and tokens in a request, which an error should not repeat. The
 * shortest are left out: they are in many ordinary words.
 */
function sentSecrets(token: string | undefined, body: unknown): string[] {
  const texts: string[] = [];
  // Visits every value that is sent, however deep.
  JSON.stringify(body, (name, value: unknown) => {
    const isSecret = /password|token/i.test(name);
    if (isSecret && typeof value === "string" && value.length > 3) {
      texts.push(value);
    }
    return value;
  });
  // A text answer can quote the request's JSON, where a quote is escaped.
  const escaped = texts.map((text) => JSON.stringify(text).slice(1, -1));
  return [...(token ? [token] : []), ...texts, ...escaped];
}

/**
 * The API's own words for an error, when it sent any. The format is being
 * changed on the API side, so several shapes are accepted and none is required.
 * Words that repeat a password or token from the request are dropped. That
 * catches a plain copy, not every altered one: what keeps these words out of the
 * logs is that `ApiError` does not print them.
 */
async function errorBodyOf(
  response: Response,
  sent: string[],
): Promise<{ serverMessage?: string; code?: string; reason?: string }> {
  // What a failing server or gateway says is about its insides.
  if (response.status >= 500) return {};

  let message: unknown;
  let names: { code?: string; reason?: string } = {};
  try {
    const text = await response.text();
    if ((response.headers.get("content-type") ?? "").includes("json")) {
      const body: unknown = JSON.parse(text);
      message = messageIn(body);
      names = namesIn(body);
    } else if (!text.trimStart().startsWith("<")) {
      // An HTML error page from a gateway is not a message for people.
      message = text;
    }
  } catch {
    return {};
  }
  return { ...names, serverMessage: serverMessageIn(message, sent) };
}

function serverMessageIn(message: unknown, sent: string[]): string | undefined {
  if (typeof message !== "string") return undefined;
  // Before it is cut, which could leave half a password at the end.
  const whole = message;
  if (sent.some((text) => whole.includes(text))) return undefined;
  const trimmed = message.trim();
  if (!trimmed || httpPhrases.has(trimmed.toLowerCase())) return undefined;
  return trimmed.slice(0, maxServerMessageLength);
}

export async function apiRequest<Schema extends z.ZodType>({
  path,
  method = "GET",
  body,
  bytes,
  token,
  schema,
  timeoutMs: timeout = timeoutMs,
}: ApiRequest<Schema>): Promise<z.output<Schema>> {
  const base = apiBaseUrl();
  // Joined as text: resolved as a link, a path could name another host.
  const url = new URL(`${base.origin}${base.pathname}${path.slice(1)}`);

  const headers = new Headers({ accept: "application/json" });
  if (body !== undefined) headers.set("content-type", "application/json");
  if (bytes) headers.set("content-type", bytes.contentType);
  if (token !== undefined) {
    // It comes from a cookie and can hold anything. `Headers` would refuse it
    // with an error that repeats the token.
    if (!/^[\x21-\x7e]+$/.test(token)) throw new ApiError("unauthorized");
    headers.set("authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: bytes
        ? bytes.data
        : body === undefined
          ? undefined
          : JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
  } catch (cause) {
    throw new ApiError("network", { cause });
  }

  if (!response.ok) {
    throw new ApiError(kindOf(response.status), {
      status: response.status,
      ...(await errorBodyOf(response, sentSecrets(token, body))),
    });
  }

  let text: string;
  try {
    text = await response.text();
  } catch (cause) {
    throw new ApiError("network", { cause });
  }
  let data: unknown;
  try {
    // No content is no value: `null`, for a schema that expects it.
    data = response.status === 204 && text === "" ? null : JSON.parse(text);
  } catch {
    // No cause: the error of JSON.parse quotes the text, which can hold tokens.
    throw new ApiError("invalid_response", { status: response.status });
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    // The zod error names paths and types, not values.
    throw new ApiError("invalid_response", {
      status: response.status,
      cause: parsed.error,
    });
  }
  return parsed.data;
}
