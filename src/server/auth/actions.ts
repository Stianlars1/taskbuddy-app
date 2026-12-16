"use server";

import { hasLocale } from "next-intl";
import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";

import { type Locale, routing } from "@/i18n/routing";
import {
  type AuthAlert,
  type AuthFormState,
  fieldErrorsOf,
  recaptchaField,
  scriptField,
  type SignInField,
  signInSchema,
  type SignUpField,
  signUpSchema,
} from "@/lib/auth-forms";

import { type Session, signIn, signUp } from "../api/auth";
import { isApiError } from "../api/errors";
import { getMe, patchMe } from "../api/me";
import { verifyRecaptcha } from "../recaptcha/verify";
import { writeSessionCookies } from "../session/cookies";
import { clearSavedZone } from "../zone/cookies";
import { safeNext } from "../session/safe-next";

// Anyone can call these with anything, with or without the forms. The password
// arrives in a FormData and not as an argument of its own: `next dev` prints the
// arguments of an action, and prints a FormData as {}.

function textIn(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

/** The alert for a failed call, or the error again when it is not the API's. */
function alertFor(error: unknown): AuthAlert {
  if (!isApiError(error)) throw error;
  const { kind, status, serverMessage } = error;
  // The API writes in one language, so its words are shown only where we have
  // none of our own: about a field that it does not accept.
  if (kind === "validation" && serverMessage) {
    return { kind: "message", text: serverMessage };
  }
  // A wrong password or a taken e-mail, however the API says so. "refused" is
  // every other 4xx too: a 429 or a 405 says nothing about those.
  if (
    kind === "unauthorized" ||
    kind === "validation" ||
    kind === "conflict" ||
    (kind === "refused" && status === 403)
  ) {
    return { kind: "refused" };
  }
  // The error names the kind, the status and the network fault, not the request.
  console.error("Signing in or up failed.", error);
  return { kind: "unavailable" };
}

function formLocale(data: FormData): Locale {
  const locale = data.get("locale");
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
}

/** How long sign-in waits for the account's language before it goes on. */
const languageTimeoutMs = 3_000;

/** The language saved on the account, or null when the API does not say. */
async function accountLanguage(accessToken: string): Promise<Locale | null> {
  try {
    return (await getMe(accessToken, { timeoutMs: languageTimeoutMs }))
      .language;
  } catch (error) {
    if (!isApiError(error)) throw error;
    // The message names the kind and the status, not the token.
    console.error(`Signed in without the account's language. ${error.message}`);
    return null;
  }
}

/** "/nb" or "/en/?x=1": the start page, which names no page of its own. */
const homePattern = /^\/(?:en|nb)\/?(?=$|[?#])/;

/**
 * next-intl's cookie (src/i18n/routing.ts): there when this browser chose a
 * language, or visited a page in one other than its own.
 */
const localeCookie = "NEXT_LOCALE";

/**
 * Where to go after signing in. A language the user has on this device wins:
 * a page they were on the way to (`next`) keeps the language of the address
 * they opened, and with next-intl's cookie the start page opens in the
 * sign-in page's language. Only without either does the account's language
 * apply (a new device), and the sign-in page's when the account's cannot be
 * read. Nothing is written to the account.
 */
async function destination(
  session: Session,
  data: FormData,
  store: Awaited<ReturnType<typeof cookies>>,
  language: Locale | undefined,
): Promise<string> {
  // Decided here in every case: the browser only goes where it is told.
  const next = safeNext(data.get("next"));
  if (next && !homePattern.test(next)) return next;
  const locale =
    language ??
    (store.has(localeCookie)
      ? null
      : await accountLanguage(session.accessToken)) ??
    formLocale(data);
  return next ? next.replace(homePattern, `/${locale}`) : `/${locale}`;
}

/**
 * Throws when it ends in a redirect, so not inside a `try`. `language` is the
 * account's when it is known already (just signed up).
 */
async function enterApp(
  session: Session,
  data: FormData,
  language?: Locale,
): Promise<{ goTo: string }> {
  const store = await cookies();
  writeSessionCookies(store, session);
  // A zone saved for whoever was signed in before (src/server/zone).
  clearSavedZone(store);
  const goTo = await destination(session, data, store, language);
  // Next drops a redirect when the visitor navigates before it arrives, and the
  // router would keep the document, with Google's script in it.
  if (data.has(scriptField)) return { goTo };
  // `goTo` already has its locale, so this is Next's own redirect.
  redirect(goTo, RedirectType.replace);
}

export async function signInAction(
  _previous: AuthFormState<SignInField>,
  data: FormData,
): Promise<AuthFormState<SignInField>> {
  const email = textIn(data, "email");
  const values = { email };

  const parsed = signInSchema.safeParse({
    email,
    password: textIn(data, "password"),
  });
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), values };
  }

  let session: Session;
  try {
    session = await signIn(parsed.data);
  } catch (error) {
    return { alert: alertFor(error), values };
  }
  return enterApp(session, data);
}

export async function signUpAction(
  _previous: AuthFormState<SignUpField>,
  data: FormData,
): Promise<AuthFormState<SignUpField>> {
  const values = {
    firstName: textIn(data, "firstName"),
    lastName: textIn(data, "lastName"),
    email: textIn(data, "email"),
  };

  const parsed = signUpSchema.safeParse({
    ...values,
    password: textIn(data, "password"),
  });
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsOf(parsed.error), values };
  }

  const check = await verifyRecaptcha(data.get(recaptchaField));
  if (check !== "passed") {
    return {
      alert: { kind: check === "refused" ? "robot" : "unavailable" },
      values,
    };
  }

  let session: Session;
  try {
    session = await signUp(parsed.data);
  } catch (error) {
    return { alert: alertFor(error), values };
  }
  // The language the account was made in is its language: the next sign-in,
  // on any device, opens in it. The account exists either way.
  const language = formLocale(data);
  try {
    await patchMe(session.accessToken, { language });
  } catch (error) {
    if (!isApiError(error)) throw error;
    console.error(`Signed up without saving the language. ${error.message}`);
  }
  return enterApp(session, data, language);
}
