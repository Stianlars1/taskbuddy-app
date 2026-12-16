"use server";

import { hasLocale } from "next-intl";

import { type Locale, routing } from "@/i18n/routing";
import {
  checkName,
  type NameFieldErrors,
  type Names,
  nameFields,
} from "@/lib/profile/name";
import { planPicture, sniffPicture } from "@/lib/profile/picture";
import type {
  LanguageSave,
  NameSaveResult,
  PictureRemoval,
  PictureResult,
  Profile,
  ProfileRead,
} from "@/lib/profile/profile";

import { type ApiError, isApiError } from "../api/errors";
import { getMe, type Me, patchMe, putPicture, removePicture } from "../api/me";
import { pictureRefusal } from "./profile-refusal";
import { withAccessToken } from "../session/with-access-token";

// Settings › Profil, and the language saved on the account. Anyone can call
// these with anything: the input is checked here, and the API checks it again.
// A token the API does not take ends in sign-in (withAccessToken); every other
// failure is an answer the page can show. The picture's signed link is in the
// answers, for the page, and in no log: the errors logged here name the kind
// and the status only.

function textIn(data: FormData, name: string): string | undefined {
  const value = data.get(name);
  return typeof value === "string" ? value : undefined;
}

function localeOf(value: unknown): Locale {
  return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
}

/** A token the API does not take goes on to withAccessToken: sign-in. */
function rethrowUnlessApi(error: unknown): asserts error is ApiError {
  if (!isApiError(error) || error.kind === "unauthorized") throw error;
}

const profileOf = ({
  firstName,
  lastName,
  email,
  pictureUrl,
}: Me): Profile => ({
  firstName,
  lastName,
  email,
  pictureUrl,
});

/** No answer at all: the change may have been made. */
const noAnswer = (error: ApiError) => error.kind === "network";

/**
 * Changes the first or the last name (`PATCH /api/v2/me`). The form sends only
 * the names that changed; a field that is not sent is left as it is.
 */
export async function saveNamesAction(data: FormData): Promise<NameSaveResult> {
  const patch: Partial<Names> = {};
  const fieldErrors: NameFieldErrors = {};
  for (const field of nameFields) {
    const value = textIn(data, field);
    if (value === undefined) continue;
    const error = checkName(value);
    if (error) fieldErrors[field] = error;
    else patch[field] = value.trim();
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "refused", fieldErrors };
  }
  if (Object.keys(patch).length === 0) return { status: "failed" };

  return withAccessToken(
    async (token): Promise<NameSaveResult> => {
      try {
        return {
          status: "saved",
          profile: profileOf(await patchMe(token, patch)),
        };
      } catch (error) {
        rethrowUnlessApi(error);
        if (error.code === "ACCOUNT_BUSY") return { status: "busy" };
        // The form checks the API's rule: a 400 here is a rule it does not know.
        console.error("Saving the name failed.", error);
        return { status: noAnswer(error) ? "unknown" : "failed" };
      }
    },
    localeOf(data.get("locale")),
  );
}

/**
 * Sets the picture (`PUT /api/v2/me/picture`) from the file the page sends,
 * which the page has made small enough. Checked again here: the type by its
 * first bytes and the size, so that nothing is sent the API would refuse.
 */
export async function uploadPictureAction(
  data: FormData,
): Promise<PictureResult> {
  const file = data.get("picture");
  if (!(file instanceof Blob)) {
    return { status: "refused", reason: "notJpegOrPng" };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffPicture(bytes);
  if (!type) return { status: "refused", reason: "notJpegOrPng" };
  // Not decoded here: the size alone decides whether it can be sent.
  const plan = planPicture({ type, bytes: bytes.length, size: null });
  if (plan.kind === "refuse") return { status: "refused", reason: plan.reason };

  return withAccessToken(
    async (token): Promise<PictureResult> => {
      try {
        const me = await putPicture(token, { data: bytes, type });
        return { status: "saved", profile: profileOf(me) };
      } catch (error) {
        rethrowUnlessApi(error);
        const reason = pictureRefusal(error);
        if (reason) return { status: "refused", reason };
        console.error("Setting the picture failed.", error);
        return { status: noAnswer(error) ? "unknown" : "failed" };
      }
    },
    localeOf(data.get("locale")),
  );
}

/** Removes the picture (`DELETE /api/v2/me/picture`). */
export async function removePictureAction(
  locale: string,
): Promise<PictureRemoval> {
  return withAccessToken(async (token): Promise<PictureRemoval> => {
    try {
      await removePicture(token);
    } catch (error) {
      rethrowUnlessApi(error);
      if (error.code === "ACCOUNT_BUSY") return { status: "busy" };
      console.error("Removing the picture failed.", error);
      return { status: noAnswer(error) ? "unknown" : "failed" };
    }
    return { status: "removed" };
  }, localeOf(locale));
}

/** The profile as the API has it now, after an answer that never came. */
export async function readProfileAction(locale: string): Promise<ProfileRead> {
  return withAccessToken(async (token): Promise<ProfileRead> => {
    try {
      return { status: "read", profile: profileOf(await getMe(token)) };
    } catch (error) {
      rethrowUnlessApi(error);
      console.error("Reading the profile failed.", error);
      return { status: "failed" };
    }
  }, localeOf(locale));
}

/**
 * Saves the language on the account (`PATCH /api/v2/me`), so that the next
 * sign-in, on any device, opens in it. The page has already changed language:
 * a failure changes nothing on screen.
 */
export async function saveLanguageAction(
  language: string,
): Promise<LanguageSave> {
  if (!hasLocale(routing.locales, language)) return { status: "failed" };
  return withAccessToken(async (token): Promise<LanguageSave> => {
    try {
      await patchMe(token, { language });
      return { status: "saved" };
    } catch (error) {
      rethrowUnlessApi(error);
      console.error("Saving the language on the account failed.", error);
      return { status: "failed" };
    }
  }, language);
}
