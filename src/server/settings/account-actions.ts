"use server";

import { hasLocale } from "next-intl";
import { cookies } from "next/headers";

import { type Locale, routing } from "@/i18n/routing";
import {
  checkPasswordChange,
  type PasswordChangeResult,
} from "@/lib/password-change";

import { signOutEverywhere } from "../api/auth";
import { type ApiError, isApiError } from "../api/errors";
import { changePassword, deleteAccount } from "../api/me";
import { passwordRefusal } from "./password-refusal";
import { writeSessionCookies } from "../session/cookies";
import { withAccessToken } from "../session/with-access-token";

// Settings › Passord and Konto. Anyone can call these with anything: the input
// is checked here, and the API checks it again. Passwords arrive in a FormData
// and not as arguments: `next dev` prints an action's arguments, and prints a
// FormData as {}. A token the API does not take ends in sign-in
// (withAccessToken); every other failure is an answer the page can show.

function textIn(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

function localeIn(data: FormData): Locale {
  const locale = data.get("locale");
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
}

/** A token the API does not take goes on to withAccessToken: sign-in. */
function rethrowUnlessApi(error: unknown): asserts error is ApiError {
  if (!isApiError(error) || error.kind === "unauthorized") throw error;
}

/**
 * Changes the password (`PUT /api/v2/me/password`) and keeps this device
 * signed in with the new pair the API answers; every other device is signed
 * out by the API.
 */
export async function changePasswordAction(
  data: FormData,
): Promise<PasswordChangeResult> {
  const values = {
    currentPassword: textIn(data, "currentPassword"),
    newPassword: textIn(data, "newPassword"),
    repeatPassword: textIn(data, "repeatPassword"),
  };
  const fieldErrors = checkPasswordChange(values);
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "refused", fieldErrors };
  }

  return withAccessToken(async (token): Promise<PasswordChangeResult> => {
    let pair;
    try {
      pair = await changePassword(token, values);
    } catch (error) {
      // Mapped before withAccessToken sees it: a wrong password is not a
      // missing session, whatever its status.
      if (isApiError(error)) {
        const refusal = passwordRefusal(error);
        if (refusal) return refusal;
      }
      rethrowUnlessApi(error);
      // The error names the kind and the status, not the request.
      console.error("Changing the password failed.", error);
      // No answer: the API may have changed it all the same.
      return { status: error.kind === "network" ? "unknown" : "failed" };
    }
    // The old refresh token is revoked: without these, this device would be
    // signed out at its next refresh.
    writeSessionCookies(await cookies(), pair);
    return { status: "saved" };
  }, localeIn(data));
}

/**
 * - `done`: every session is ended at the API; the page then signs this
 *   browser out (the sign-out form), which drops its cookies.
 * - `failed`: nothing changed, as far as the page can tell.
 */
export type SignOutEverywhereResult = { status: "done" | "failed" };

/** Ends every session of the user (`POST /api/v2/auth/sign-out-everywhere`). */
export async function signOutEverywhereAction(
  locale: string,
): Promise<SignOutEverywhereResult> {
  return withAccessToken(
    async (token): Promise<SignOutEverywhereResult> => {
      try {
        await signOutEverywhere(token);
      } catch (error) {
        rethrowUnlessApi(error);
        console.error("Signing out everywhere failed.", error);
        return { status: "failed" };
      }
      return { status: "done" };
    },
    hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
  );
}

/**
 * - `deleted`: the account is gone; the page then signs this browser out with
 *   the notice for a deleted account.
 * - `incorrect`: the password is not the account's; nothing was deleted.
 * - `required`: no password was given.
 * - `busy`: another change held the account (409); nothing was deleted.
 * - `failed`: the API answered with a failure; nothing was deleted.
 * - `unknown`: no answer came (a timeout, a lost connection): the account may
 *   be gone all the same.
 */
export type DeleteAccountResult = {
  status: "deleted" | "incorrect" | "required" | "busy" | "failed" | "unknown";
};

/** Deletes the account (`DELETE /api/v2/me`) after the password. */
export async function deleteAccountAction(
  data: FormData,
): Promise<DeleteAccountResult> {
  const password = textIn(data, "password");
  if (password === "") return { status: "required" };

  return withAccessToken(async (token): Promise<DeleteAccountResult> => {
    try {
      await deleteAccount(token, password);
    } catch (error) {
      if (isApiError(error) && error.code === "INCORRECT_PASSWORD") {
        return { status: "incorrect" };
      }
      rethrowUnlessApi(error);
      if (error.kind === "conflict") return { status: "busy" };
      console.error("Deleting the account failed.", error);
      return { status: error.kind === "network" ? "unknown" : "failed" };
    }
    return { status: "deleted" };
  }, localeIn(data));
}
