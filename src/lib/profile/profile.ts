import type { NameFieldErrors } from "./name";
import type { PictureRefusal } from "./picture";

// What Settings › Profil shows and what its actions answer. Sent to the
// browser: the picture's signed link is there to be shown, and goes to no log.

export type Profile = {
  firstName: string;
  lastName: string;
  email: string;
  /** Signed for 7 days, or null: initials then. */
  pictureUrl: string | null;
};

/**
 * - `saved`: the API changed it; `profile` is the account after it.
 * - `busy`: another change held the account (409); nothing changed.
 * - `failed`: the API answered with a failure; nothing changed.
 * - `unknown`: no answer came: it may have changed all the same. The page
 *   reads the profile again.
 */
type Outcome =
  | { status: "saved"; profile: Profile }
  | { status: "busy" | "failed" | "unknown" };

/** The name form's answer; `refused` for a name that breaks a rule. */
export type NameSaveResult =
  Outcome | { status: "refused"; fieldErrors: NameFieldErrors };

/** A picture's answer; `refused` with the reason the picture was not taken. */
export type PictureResult =
  | Exclude<Outcome, { status: "busy" }>
  | { status: "refused"; reason: PictureRefusal };

/** Removing the picture (204, also when there was none). */
export type PictureRemoval = {
  status: "removed" | "busy" | "failed" | "unknown";
};

/** Reading the profile again: the account as it is, or nothing. */
export type ProfileRead =
  { status: "read"; profile: Profile } | { status: "failed" };

/** Saving the language on the account. The choice on screen stays either way. */
export type LanguageSave = { status: "saved" | "failed" };
