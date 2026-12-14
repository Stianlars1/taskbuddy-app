import { searchPath } from "@/lib/search/path";
import { answerSchema, type SearchAnswer } from "@/lib/search/schema";

/**
 * Asks the app's search route (`/<locale>/task-search`), which asks the API
 * with the session's token. Never throws for an answer: whatever is not one of
 * the route's answers is `failed`. There is no way to abort it, on purpose: the
 * answer may carry a renewed session (controller.ts).
 */
export async function askSearch(
  locale: string,
  query: string,
): Promise<SearchAnswer> {
  let response: Response;
  try {
    response = await fetch(`/${encodeURIComponent(locale)}${searchPath}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query }),
      cache: "no-store",
      credentials: "same-origin",
      // Without a session the proxy sends a page to sign-in. That is not an
      // answer to read, but a sign that the session is gone.
      redirect: "manual",
    });
  } catch {
    return { status: "failed" };
  }
  if (response.type === "opaqueredirect") return { status: "signedOut" };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { status: "failed" };
  }
  const parsed = answerSchema.safeParse(body);
  return parsed.success ? parsed.data : { status: "failed" };
}
