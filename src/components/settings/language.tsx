"use client";

import { useLocale, useTranslations } from "next-intl";
import { RadioGroup } from "radix-ui";

import { usePathname, useRouter } from "@/i18n/navigation";
import { hasLocale } from "next-intl";
import { routing, type Locale } from "@/i18n/routing";

import {
  saveLanguage,
  saveLanguageAgain,
  useLanguageSave,
} from "@/components/i18n/language-save";

import { RadioDot } from "./appearance";
import { ChoiceGroup } from "./choice";

/** Each language under its own name, as the design writes it. */
const names: Record<Locale, string> = {
  nb: "Norsk (bokmål)",
  en: "English",
};

/** Norwegian first, as in the design. */
const order: Locale[] = ["nb", "en"];

/**
 * The language of the app: the same page in the other language, as the user
 * menu does it (the URL's locale, and next-intl's NEXT_LOCALE cookie). Each
 * shows today's date in it, so the choice shows what changes. The choice is
 * saved on the account as well, for the API's mails; when that fails, the
 * page stays in the chosen language and says so.
 */
export function Language({
  label,
  samples,
}: {
  /** The id of the section's heading, which names the group. */
  label: string;
  /** Today in each language, or null while it is not known. */
  samples: Record<Locale, string> | null;
}) {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const save = useLanguageSave();
  // Rendered without the texts in a test of the choice alone.
  const t = useTranslations("Settings.language");

  return (
    <>
      <ChoiceGroup
        aria-labelledby={label}
        value={locale}
        onValueChange={(value) => {
          if (!hasLocale(routing.locales, value) || value === locale) return;
          saveLanguage(value);
          // `pathname` has no query or fragment: keep both (#language).
          const { search, hash } = window.location;
          router.replace(`${pathname}${search}${hash}`, { locale: value });
        }}
        className="flex flex-col overflow-hidden rounded-xl border border-border-strong"
      >
        {order.map((value) => (
          <RadioGroup.Item
            key={value}
            value={value}
            lang={value}
            // The group does not report the language already chosen: a click
            // on it tries a failed save again.
            onClick={() => {
              if (value === locale) saveLanguageAgain(value);
            }}
            className="group flex h-[52px] items-center gap-3 border-t px-3.5 text-left text-sm font-medium outline-none first:border-t-0 hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=checked]:bg-selected"
          >
            <RadioDot />
            {names[value]}
            <span className="ml-auto text-xs font-normal text-muted-foreground">
              {samples?.[value]}
            </span>
          </RadioGroup.Item>
        ))}
      </ChoiceGroup>
      <p
        role="status"
        className="text-[13px]/[18px] text-destructive empty:hidden"
      >
        {save === "failed" ? t("saveFailed") : null}
      </p>
    </>
  );
}
