"use server";

import { hasLocale } from "next-intl";

import { routing } from "@/i18n/routing";

import { getTags } from "../api/tags";
import { isApiError } from "../api/errors";
import { withAccessToken } from "../session/with-access-token";

/**
 * The names of the user's tags, for the tag field's suggestions, or null when
 * they could not be read: the field then only offers what is typed. A missing
 * session ends in sign-in.
 */
export async function tagSuggestionsAction(
  locale: string,
): Promise<string[] | null> {
  return withAccessToken(
    async (token) => {
      try {
        return (await getTags(token)).map(({ name }) => name);
      } catch (error) {
        // A token the API does not take goes on to withAccessToken: sign-in.
        if (isApiError(error) && error.kind === "unauthorized") throw error;
        console.error("Reading the tags failed.", error);
        return null;
      }
    },
    hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
  );
}
