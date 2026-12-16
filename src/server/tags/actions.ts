"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";

import { type Locale, routing } from "@/i18n/routing";
import { type TagTone, tagTone } from "@/lib/board/columns";
import { idSchema } from "@/lib/board/schema";
import { type TagChangeInput, tagChangeSchema } from "@/lib/tags/change";

import { type ApiError, isApiError } from "../api/errors";
import { deleteTag, getTags, patchTag } from "../api/tags";
import { withAccessToken } from "../session/with-access-token";
import { type TagRefusal, tagRefusalOf } from "./refusal";

// The tag field's suggestions and Settings › Tagger. Anyone can call these
// with anything: the input is checked here, and the API checks again that the
// tag is the caller's. A token the API does not take ends in sign-in
// (withAccessToken); every other failure is an answer the page can show.

function localeOf(locale: string): Locale {
  return hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
}

/** A token the API does not take goes on to withAccessToken: sign-in. */
function rethrowUnlessApi(error: unknown): asserts error is ApiError {
  if (!isApiError(error) || error.kind === "unauthorized") throw error;
}

/** One of the user's tags as the tag field offers it, in its colour. */
export type TagSuggestion = { name: string; tone: TagTone };

/**
 * The user's tags, for the tag field's suggestions, or null when they could
 * not be read: the field then only offers what is typed. A missing session
 * ends in sign-in.
 */
export async function tagSuggestionsAction(
  locale: string,
): Promise<TagSuggestion[] | null> {
  return withAccessToken(async (token) => {
    try {
      return (await getTags(token)).map(({ name, color }) => ({
        name,
        tone: tagTone(name, color),
      }));
    } catch (error) {
      rethrowUnlessApi(error);
      console.error("Reading the tags failed.", error);
      return null;
    }
  }, localeOf(locale));
}

export type ChangeTagResult =
  { status: "saved"; name: string; tone: TagTone } | { status: TagRefusal };

/**
 * Renames or recolours a tag (`PATCH /api/v2/tags/{id}`) on every board. When
 * it is saved, or may have been, the page is read again, so that every view
 * of the tag (Settings, the board, the task, the filter) has its new name and
 * colour.
 */
export async function changeTagAction(
  input: TagChangeInput,
  locale: string,
): Promise<ChangeTagResult> {
  const parsed = tagChangeSchema.safeParse(input);
  if (!parsed.success) return { status: "rejected" };
  const { tagId, ...change } = parsed.data;

  return withAccessToken(async (token): Promise<ChangeTagResult> => {
    let tag;
    try {
      tag = await patchTag(token, tagId, change);
    } catch (error) {
      rethrowUnlessApi(error);
      const refusal = tagRefusalOf(error);
      // The error names the kind and the status, not the request or token.
      if (refusal !== "taken") console.error("Changing a tag failed.", error);
      if (refusal === "gone" || refusal === "unknown") refresh();
      return { status: refusal };
    }
    refresh();
    return {
      status: "saved",
      name: tag.name,
      tone: tagTone(tag.name, tag.color),
    };
  }, localeOf(locale));
}

export type DeleteTagResult = { status: "deleted" } | { status: TagRefusal };

/**
 * Deletes a tag (`DELETE /api/v2/tags/{id}`): it goes from every task that had
 * it, and the tasks stay. The page is read again when it is gone, or may be.
 */
export async function deleteTagAction(
  tagId: number,
  locale: string,
): Promise<DeleteTagResult> {
  const parsed = idSchema.max(Number.MAX_SAFE_INTEGER).safeParse(tagId);
  if (!parsed.success) return { status: "rejected" };

  return withAccessToken(async (token): Promise<DeleteTagResult> => {
    try {
      await deleteTag(token, parsed.data);
    } catch (error) {
      rethrowUnlessApi(error);
      const refusal = tagRefusalOf(error);
      console.error("Deleting a tag failed.", error);
      if (refusal === "gone" || refusal === "unknown") refresh();
      return { status: refusal };
    }
    refresh();
    return { status: "deleted" };
  }, localeOf(locale));
}
