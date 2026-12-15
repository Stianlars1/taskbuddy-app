import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { sectionId, type SettingsSection } from "./sections";

// The blocks of the Settings page, as the design's frame `Innstillinger` has
// them. Server components: the controls inside them are the client's.

/**
 * One section: its heading and description beside its card on a wide screen,
 * above it on a narrow one. `scroll-mt` keeps the heading clear of the bar.
 */
export function SettingsSectionBlock({
  section,
  title,
  description,
  children,
}: {
  section: SettingsSection;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const id = sectionId(section);
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="grid scroll-mt-16 gap-4 border-t py-7 first:border-t-0 first:pt-0 xl:grid-cols-[260px_minmax(0,1fr)] xl:gap-8"
    >
      <div>
        <h2 id={`${id}-heading`} className="text-base/6 font-semibold">
          {title}
        </h2>
        <p className="mt-1 text-[13px]/[19px] text-pretty text-muted-foreground">
          {description}
        </p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** The design's card that holds a section's controls. */
export function SettingsCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-[14px] border bg-surface p-5 shadow-card",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A section a later change fills: what it will hold, and no controls. */
export function SoonCard({ badge, text }: { badge: string; text: string }) {
  return (
    <SettingsCard className="items-start gap-2 border-dashed shadow-none">
      <span className="rounded-full bg-muted px-2 text-xs/5 font-medium text-muted-foreground">
        {badge}
      </span>
      <p className="text-sm text-muted-foreground">{text}</p>
    </SettingsCard>
  );
}
