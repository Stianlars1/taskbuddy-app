import { answerSchema, type SearchAnswer } from "@/lib/search/schema";

/**
 * Asks the app's search route (`/<locale>/task-search`), which asks the API
 * with the session's token. Never throws for an answer: whatever is not one of
 * the route's answers is `failed`. An abort rejects, as fetch does.
 */
export async function askSearch(
  locale: string,
  query: string,
  signal: AbortSignal,
): Promise<SearchAnswer> {
  let response: Response;
  try {
    response = await fetch(`/${encodeURIComponent(locale)}/task-search`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query }),
      signal,
      cache: "no-store",
      credentials: "same-origin",
      // Without a session the proxy sends a page to sign-in. That is not an
      // answer to read, but a sign that the session is gone.
      redirect: "manual",
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return { status: "failed" };
  }
  if (response.type === "opaqueredirect") return { status: "signedOut" };
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    if (signal.aborted) throw error;
    return { status: "failed" };
  }
  const parsed = answerSchema.safeParse(body);
  return parsed.success ? parsed.data : { status: "failed" };
}
