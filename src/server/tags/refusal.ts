import type { ApiError } from "../api/errors";

/**
 * Why a tag was not changed or deleted. Nothing was, unless `unknown`.
 *
 * - `taken`: the user has another tag of that name, in some case (409
 *   TAG_NAME_TAKEN). No merge: the user picks another name.
 * - `busy`: another change held the tag (409 TAG_BUSY): trying again works.
 * - `gone`: the tag is no longer there (deleted elsewhere): the page reads the
 *   tags again.
 * - `rejected`: the API did not take what was sent (400), or this action did
 *   not.
 * - `failed`: the API answered with a failure.
 * - `unknown`: no answer came (a timeout, a lost connection): the change may
 *   have been made all the same. The page reads the tags again.
 */
export type TagRefusal =
  "taken" | "busy" | "gone" | "rejected" | "failed" | "unknown";

/** What a failed tag write was, for the page. */
export function tagRefusalOf(error: ApiError): TagRefusal {
  if (error.code === "TAG_NAME_TAKEN") return "taken";
  if (error.code === "TAG_BUSY") return "busy";
  if (error.kind === "not_found") return "gone";
  if (error.kind === "validation") return "rejected";
  if (error.kind === "network") return "unknown";
  return "failed";
}
