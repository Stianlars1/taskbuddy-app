"use client";

import {
  Clock,
  Globe,
  KeyRound,
  type LucideIcon,
  SunMoon,
  Tag,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import { sectionId, type SettingsSection, settingsSections } from "./sections";

const icons: Record<SettingsSection, LucideIcon> = {
  profile: UserRound,
  password: KeyRound,
  appearance: SunMoon,
  language: Globe,
  timeZone: Clock,
  tags: Tag,
  account: TriangleAlert,
};

/**
 * Links to the page's sections: a column beside them on a wide screen, a row
 * of chips above them on a narrow one. The section in view is marked.
 */
export function SettingsNav({
  label,
  titles,
}: {
  label: string;
  titles: Record<SettingsSection, string>;
}) {
  const [current, setCurrent] = useState<SettingsSection>(settingsSections[0]);

  useEffect(() => {
    const elements = settingsSections.flatMap((section) => {
      const element = document.getElementById(sectionId(section));
      return element ? [{ section, element }] : [];
    });
    // The section whose top has passed the upper part of the window last.
    const update = () => {
      const line = window.innerHeight * 0.3;
      let found = elements[0]?.section;
      for (const { section, element } of elements) {
        if (element.getBoundingClientRect().top <= line) found = section;
      }
      // At the foot of the page the last sections cannot reach the line:
      // the one linked to, while it is in view, else the last.
      const atEnd =
        window.innerHeight + window.scrollY >=
        document.documentElement.scrollHeight - 2;
      if (window.scrollY <= 0) {
        // At the top, also on a page that fits the window: the first.
        found = elements[0]?.section;
      } else if (atEnd) {
        const hash = window.location.hash.slice(1);
        const linked = elements.find(
          ({ element }) =>
            element.id === hash && element.getBoundingClientRect().top >= 0,
        );
        found = linked?.section ?? elements.at(-1)?.section ?? found;
      }
      if (found) setCurrent(found);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("hashchange", update);
    };
  }, []);

  return (
    <nav
      aria-label={label}
      className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 lg:sticky lg:top-20 lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:px-0 lg:pb-0"
    >
      {settingsSections.map((section) => {
        const Icon = icons[section];
        const here = section === current;
        return (
          <a
            key={section}
            href={`#${sectionId(section)}`}
            aria-current={here ? "true" : undefined}
            className={cn(
              "flex h-9 flex-none items-center gap-2 rounded-full border border-border-strong bg-surface px-3 text-[13px] font-medium whitespace-nowrap transition-colors outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring",
              "lg:gap-2.5 lg:rounded-[7px] lg:border-0 lg:bg-transparent lg:px-2.5 lg:text-sm",
              "aria-[current=true]:border-foreground aria-[current=true]:bg-foreground aria-[current=true]:text-background",
              "lg:aria-[current=true]:bg-selected lg:aria-[current=true]:font-semibold lg:aria-[current=true]:text-selected-foreground",
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn(
                "hidden size-4 text-muted-foreground lg:block",
                here && "lg:text-selected-foreground",
              )}
            />
            {titles[section]}
          </a>
        );
      })}
    </nav>
  );
}
