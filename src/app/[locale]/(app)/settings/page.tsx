import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";

import { AccountSetting } from "@/components/settings/account";
import { Appearance } from "@/components/settings/appearance";
import { Language } from "@/components/settings/language";
import { PasswordSetting } from "@/components/settings/password";
import {
  ProfileSetting,
  ProfileLoading,
  ProfileUnavailable,
} from "@/components/settings/profile";
import {
  SettingsCard,
  SettingsSectionBlock,
} from "@/components/settings/section";
import {
  type SettingsSection,
  settingsSections,
} from "@/components/settings/sections";
import { SettingsNav } from "@/components/settings/settings-nav";
import { TagsSetting } from "@/components/settings/tags";
import { TimeZoneSetting } from "@/components/settings/time-zone";
import type { KnownZone } from "@/components/zone/zone-state";
import { routing } from "@/i18n/routing";
import { tagTone } from "@/lib/board/columns";
import { formatLongDay, todayIn } from "@/lib/date/calendar";
import type { Profile } from "@/lib/profile/profile";
import { isTimeZone } from "@/lib/zone/zone";
import { isApiError } from "@/server/api/errors";
import { getTags } from "@/server/api/tags";
import { getTimeZone } from "@/server/api/time-zone";
import { getCurrentMe } from "@/server/session/current-user";
import { withAccessToken } from "@/server/session/with-access-token";
import { readZoneCookies } from "@/server/zone/cookies";
import { currentTimeZone } from "@/server/zone/user-zone";

// Deleting the account waits up to 25 s for the API (`deleteAccount` in
// `src/server/api/me.ts`). A page's `maxDuration` covers the Server Actions
// used on it, so the function is not cut first where the platform's default
// is shorter (Vercel without Fluid compute: 10 s).
export const maxDuration = 30;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Settings");
  return { title: t("title") };
}

// Settings, as the design's frame `Innstillinger`: a nav to the sections and
// the sections, each its heading beside its card. Everything outside the
// <Suspense> boundaries is made when the app is built: nothing about a user
// may be put there.
export default async function SettingsPage() {
  const [t, { Settings: messages }] = await Promise.all([
    getTranslations("Settings"),
    getMessages(),
  ]);
  const titles = Object.fromEntries(
    settingsSections.map((section) => [section, t(`${section}.title`)]),
  ) as Record<SettingsSection, string>;
  const section = (name: SettingsSection) => ({
    section: name,
    title: titles[name],
    description: t(`${name}.description`),
  });

  return (
    <div className="w-full p-4 md:px-10 md:py-8">
      <div className="mb-6 md:mb-7">
        <h1 className="text-2xl/9 font-semibold tracking-[-0.02em] md:text-[28px]">
          {t("title")}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {t("description")}
        </p>
      </div>
      <div className="grid max-w-[1040px] items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
        <SettingsNav label={t("sections")} titles={titles} />
        {/* These controls are rendered in the browser too, with their texts. */}
        <NextIntlClientProvider
          messages={{
            Settings: {
              profile: messages.profile,
              language: messages.language,
              timeZone: messages.timeZone,
              password: messages.password,
              account: messages.account,
              tags: messages.tags,
            },
          }}
        >
          <div className="min-w-0">
            <SettingsSectionBlock {...section("profile")}>
              <Suspense fallback={<ProfileLoading text={t("loading")} />}>
                <ProfileWithData unavailable={t("profile.unavailable")} />
              </Suspense>
            </SettingsSectionBlock>
            <SettingsSectionBlock {...section("password")}>
              <PasswordSetting />
            </SettingsSectionBlock>
            <SettingsSectionBlock {...section("appearance")}>
              <SettingsCard>
                <Appearance
                  label="appearance-heading"
                  names={{
                    light: t("appearance.light"),
                    dark: t("appearance.dark"),
                    system: t("appearance.system"),
                  }}
                />
              </SettingsCard>
            </SettingsSectionBlock>
            <SettingsSectionBlock {...section("language")}>
              <SettingsCard>
                <Suspense
                  fallback={
                    <Language label="language-heading" samples={null} />
                  }
                >
                  <LanguageWithDates />
                </Suspense>
              </SettingsCard>
            </SettingsSectionBlock>
            <SettingsSectionBlock {...section("timeZone")}>
              <SettingsCard>
                <Suspense
                  fallback={
                    <TimeZoneSetting label="time-zone-heading" initial={null} />
                  }
                >
                  <TimeZoneWithChoice />
                </Suspense>
              </SettingsCard>
            </SettingsSectionBlock>
            <SettingsSectionBlock {...section("tags")}>
              <Suspense
                fallback={
                  <SettingsCard className="h-[190px]">{null}</SettingsCard>
                }
              >
                <TagsWithCounts />
              </Suspense>
            </SettingsSectionBlock>
            <SettingsSectionBlock {...section("account")}>
              <AccountSetting />
            </SettingsSectionBlock>
          </div>
        </NextIntlClientProvider>
      </div>
    </div>
  );
}

/**
 * The profile as the API has it. When the API cannot answer there is nothing
 * to change: the section says so, and the rest of the page stays.
 */
async function ProfileWithData({ unavailable }: { unavailable: string }) {
  await connection();
  let profile: Profile | null = null;
  try {
    // The sidebar reads the same, once per render (`cache`).
    const { firstName, lastName, email, pictureUrl } = await getCurrentMe();
    profile = { firstName, lastName, email, pictureUrl };
  } catch (error) {
    unstable_rethrow(error);
    if (!isApiError(error)) throw error;
    // The message names the kind and the status, not the token.
    console.error(`Settings are shown without the profile. ${error.message}`);
  }
  return profile ? (
    <ProfileSetting initial={profile} />
  ) : (
    <ProfileUnavailable text={unavailable} />
  );
}

/** The languages, each with today's date in the user's zone. Reads cookies. */
async function LanguageWithDates() {
  // Today depends on the request: not counted in a build or a prefetch.
  await connection();
  const today = todayIn(await currentTimeZone());
  const samples = Object.fromEntries(
    routing.locales.map((locale) => [locale, formatLongDay(today, locale)]),
  ) as Record<(typeof routing.locales)[number], string>;
  return <Language label="language-heading" samples={samples} />;
}

/**
 * The zone and whether the user picked it, as the API has them now. When the
 * API cannot answer, the saved zone's cookie says it, else nothing is marked
 * until the browser's report has answered.
 */
async function TimeZoneWithChoice() {
  // Asked of the API for the request: not in a build or a prefetch.
  await connection();
  let initial: KnownZone | null = null;
  try {
    const { timeZone, timeZoneMode } = await withAccessToken(getTimeZone);
    if (isTimeZone(timeZone)) initial = { zone: timeZone, mode: timeZoneMode };
  } catch (error) {
    unstable_rethrow(error);
    if (!isApiError(error)) throw error;
    // The message names the kind and the status, not the token.
    console.error(
      `Settings are shown without the API's zone. ${error.message}`,
    );
    const { saved } = readZoneCookies(await cookies());
    if (saved) initial = { zone: saved.zone, mode: saved.mode };
  }
  return <TimeZoneSetting label="time-zone-heading" initial={initial} />;
}

/**
 * The user's tags with how many tasks have each, as the API has them now.
 * When the API cannot answer, the section says so and offers to try again.
 */
async function TagsWithCounts() {
  // Asked of the API for the request: not in a build or a prefetch.
  await connection();
  let tags = null;
  try {
    tags = (await withAccessToken(getTags)).map(
      ({ id, name, color, taskCount }) => ({
        id,
        name,
        tone: tagTone(name, color),
        color: color ?? null,
        taskCount,
      }),
    );
  } catch (error) {
    unstable_rethrow(error);
    if (!isApiError(error)) throw error;
    // The message names the kind and the status, not the token.
    console.error(`Settings are shown without the tags. ${error.message}`);
  }
  return <TagsSetting tags={tags} />;
}
