import { timeZonePath } from "@/lib/zone/path";
import { zoneAnswerSchema, type ZoneRouteAnswer } from "@/lib/zone/answer";

/**
 * Tells the app's time-zone route (`/<locale>/time-zone`) the browser's zone.
 * Never throws for an answer: whatever is not one of the route's answers is
 * `failed`, and a sign-in page in its place is `signedOut`.
 */
export async function reportZone(
  locale: string,
  timeZone: string,
): Promise<ZoneRouteAnswer> {
  let response: Response;
  try {
    response = await fetch(`/${encodeURIComponent(locale)}${timeZonePath}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ timeZone }),
      cache: "no-store",
      credentials: "same-origin",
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
  const parsed = zoneAnswerSchema.safeParse(body);
  return parsed.success ? parsed.data : { status: "failed" };
}
