"use client";

import { useTheme } from "next-themes";
import { RadioGroup } from "radix-ui";
import { useSyncExternalStore } from "react";

import { isTheme, type Theme, themes } from "@/components/theme/themes";
import { cn } from "@/lib/utils";

import { ChoiceGroup } from "./choice";

// A small picture of each theme: the sidebar, then two lanes. The app's own
// neutral surfaces, light and dark (no blue surface: 2026-12-08).
const previews: Record<Theme, { back: string; parts: string[] }> = {
  light: { back: "#e7eaee", parts: ["#ffffff", "#f9fafb", "#f9fafb"] },
  dark: { back: "#070708", parts: ["#0e0f11", "#17181b", "#17181b"] },
  system: {
    back: "linear-gradient(90deg, #e7eaee 50%, #070708 50%)",
    parts: ["#ffffff", "#f9fafb", "#17181b"],
  },
};

const noSubscribe = () => () => {};

/**
 * Lyst, Mørkt or Som systemet, saved at once in the same place as the user
 * menu's theme (next-themes). The choice is known in the browser only: until
 * then no tile is marked, so the server's HTML is the same for everyone.
 */
export function Appearance({
  label,
  names,
}: {
  /** The id of the section's heading, which names the group. */
  label: string;
  names: Record<Theme, string>;
}) {
  const { theme, setTheme } = useTheme();
  const hydrated = useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
  const selected = hydrated && isTheme(theme) ? theme : "";

  return (
    <ChoiceGroup
      aria-labelledby={label}
      value={selected}
      onValueChange={(value) => {
        if (isTheme(value)) setTheme(value);
      }}
      className="grid grid-cols-3 gap-3"
    >
      {themes.map((value) => {
        const preview = previews[value];
        return (
          <RadioGroup.Item
            key={value}
            value={value}
            className={cn(
              "group flex min-w-0 flex-col gap-2.5 rounded-xl border border-border-strong bg-surface p-2 pb-2.5 text-left transition-colors outline-none hover:border-input hover:bg-surface-2",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
              "data-[state=checked]:border-primary data-[state=checked]:shadow-[0_0_0_1px_var(--primary)]",
            )}
          >
            <span
              aria-hidden="true"
              className="flex h-[72px] gap-1.5 overflow-hidden rounded-lg border border-border p-2"
              style={{ background: preview.back }}
            >
              {preview.parts.map((color, index) => (
                <i
                  key={index}
                  className={cn(
                    "block rounded-[4px]",
                    index === 0 ? "w-[22%]" : "flex-1",
                  )}
                  style={{ background: color }}
                />
              ))}
            </span>
            <span className="flex items-center gap-2 px-1 text-[13px] font-medium">
              <RadioDot />
              <span className="min-w-0 leading-tight">{names[value]}</span>
            </span>
          </RadioGroup.Item>
        );
      })}
    </ChoiceGroup>
  );
}

/** The design's round mark, filled when its item (a radix radio) is checked. */
export function RadioDot() {
  return (
    <span
      aria-hidden="true"
      className="flex size-4 flex-none items-center justify-center rounded-full border-[1.5px] border-input group-data-[state=checked]:border-primary"
    >
      <span className="hidden size-2 rounded-full bg-primary group-data-[state=checked]:block" />
    </span>
  );
}
