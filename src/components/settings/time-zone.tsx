"use client";

import { Command as CommandPrimitive } from "cmdk";
import { Check, ChevronsUpDown } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { RadioGroup } from "radix-ui";
import { useState, useSyncExternalStore, useTransition } from "react";

import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { browserZone } from "@/components/zone/browser-zone";
import {
  keepZone,
  type KnownZone,
  useKnownZone,
  zoneChosen,
} from "@/components/zone/zone-state";
import {
  type ZoneOption,
  zoneCity,
  zoneOffset,
  zoneOptions,
} from "@/lib/zone/names";
import { keptValue } from "@/lib/zone/travel";
import { cn } from "@/lib/utils";
import { manualStart, type ZoneMode } from "@/lib/zone/zone";
import { chooseZoneAction } from "@/server/zone/choose-action";

import { RadioDot } from "./appearance";
import { ChoiceGroup } from "./choice";

const noSubscribe = () => () => {};

/** "Oslo (GMT+1)". */
function zoneLabel(zone: string, locale: string): string {
  const offset = zoneOffset(zone, locale, Date.now());
  return offset ? `${zoneCity(zone)} (${offset})` : zoneCity(zone);
}

type Message = { kind: "saved" | "error"; text: string } | null;

/**
 * Automatisk (the browser's zone, which the app reports) or a zone the user
 * picks from the zones the browser knows. A choice is saved at once with the
 * API and in the zone cookie, and the page is rendered again in it
 * (`chooseZoneAction`), so every day the app shows follows.
 *
 * `initial` is what the API said when the page was rendered; the browser's
 * report and any choice made since win over it.
 */
export function TimeZoneSetting({
  label,
  initial,
}: {
  /** The id of the section's heading, which names the group. */
  label: string;
  initial: KnownZone | null;
}) {
  const t = useTranslations("Settings.timeZone");
  const locale = useLocale();
  const known = useKnownZone();
  const current = known ?? initial;
  const browser = useSyncExternalStore(noSubscribe, browserZone, () => null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<Message>(null);

  function save(mode: ZoneMode, zone: string) {
    setMessage(null);
    startTransition(async () => {
      const result = await chooseZoneAction({ mode, zone }, locale);
      if (result.status !== "saved") {
        setMessage({ kind: "error", text: t(result.status) });
        return;
      }
      zoneChosen({ zone: result.zone, mode: result.mode });
      // A zone picked here, away from the browser's, is the user's will: the
      // travel notice does not ask about this pair.
      if (result.mode === "MANUAL" && browser && browser !== result.zone) {
        keepZone(keptValue(result.zone, browser));
      }
      setMessage({
        kind: "saved",
        text: t("saved", { zone: zoneCity(result.zone) }),
      });
    });
  }

  const autoZone = browser ?? (current?.mode === "AUTO" ? current.zone : null);

  return (
    <div className="flex flex-col">
      <ChoiceGroup
        aria-labelledby={label}
        value={current?.mode ?? ""}
        // Busy, not disabled, while a choice is saved: a disabled radio
        // loses the focus (to the body), and the keyboard user their place.
        aria-busy={pending}
        onValueChange={(value) => {
          if (pending) return;
          if (value === "AUTO") {
            if (autoZone) save("AUTO", autoZone);
            else setMessage({ kind: "error", text: t("failed") });
          } else if (value === "MANUAL") {
            // The zone in use stays, now picked; the list below changes it.
            const zone = manualStart(current, browser);
            if (zone) save("MANUAL", zone);
            else setMessage({ kind: "error", text: t("failed") });
          }
        }}
        className="flex flex-col overflow-hidden rounded-xl border border-border-strong aria-busy:cursor-wait"
      >
        <ModeItem
          value="AUTO"
          title={t("auto")}
          hint={
            autoZone ? t("autoHint", { zone: zoneLabel(autoZone, locale) }) : ""
          }
        />
        <ModeItem value="MANUAL" title={t("manual")} hint={t("manualHint")} />
      </ChoiceGroup>

      {current?.mode === "MANUAL" && (
        <div className="mt-4">
          <ZonePicker
            value={current.zone}
            busy={pending}
            onPick={(zone) => {
              if (!pending && zone !== current.zone) save("MANUAL", zone);
            }}
          />
        </div>
      )}

      <p
        aria-live="polite"
        className={cn(
          // Always there, so a screen reader hears what is put in it.
          "mt-3 text-xs empty:mt-0",
          message?.kind === "error"
            ? "text-destructive"
            : "text-muted-foreground",
        )}
      >
        {message?.text}
      </p>
    </div>
  );
}

function ModeItem({
  value,
  title,
  hint,
}: {
  value: ZoneMode;
  title: string;
  hint: string;
}) {
  return (
    <RadioGroup.Item
      value={value}
      className="group flex min-h-[52px] items-center gap-3 border-t px-3.5 py-2.5 text-left outline-none first:border-t-0 hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[state=checked]:bg-selected"
    >
      <RadioDot />
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{title}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
    </RadioGroup.Item>
  );
}

/** The zone picked, and the list to pick another from, with a search. */
function ZonePicker({
  value,
  busy,
  onPick,
}: {
  value: string;
  /** A choice is being saved: the list does not open (the focus stays). */
  busy: boolean;
  onPick: (zone: string) => void;
}) {
  const t = useTranslations("Settings.timeZone");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  // Made when the list opens: some 400 zones, each with its offset now.
  const [options, setOptions] = useState<ZoneOption[]>([]);
  const label = zoneLabel(value, locale);

  return (
    <div className="flex flex-col gap-1.5">
      <span id="time-zone-pick" className="text-[13px]/4 font-medium">
        {t("pick")}
      </span>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next && busy) return;
          if (next) setOptions(zoneOptions(locale, Date.now(), [value]));
          setOpen(next);
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-expanded={open}
            aria-controls="time-zone-list"
            aria-labelledby="time-zone-pick time-zone-value"
            aria-disabled={busy || undefined}
            className="flex h-10 w-full items-center gap-2 rounded-md border border-input bg-surface px-3 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-disabled:cursor-wait aria-disabled:opacity-50"
          >
            <span id="time-zone-value" className="truncate">
              {label}
            </span>
            <ChevronsUpDown
              aria-hidden="true"
              className="ml-auto size-4 flex-none text-muted-foreground"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          id="time-zone-list"
          align="start"
          className="w-(--radix-popover-trigger-width) min-w-72 overflow-hidden p-0"
        >
          <Command defaultValue={value} loop>
            <CommandInput placeholder={t("search")} aria-label={t("search")} />
            <CommandList className="max-h-72">
              <CommandPrimitive.Empty className="px-3 py-6 text-center text-sm text-muted-foreground">
                {t("empty")}
              </CommandPrimitive.Empty>
              {options.map((option) => (
                <CommandItem
                  key={option.id}
                  value={option.id}
                  keywords={option.keywords}
                  onSelect={() => {
                    setOpen(false);
                    onPick(option.id);
                  }}
                  className="min-h-10"
                >
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-4",
                      option.id === value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">{option.city}</span>
                    {option.region && (
                      <span className="truncate text-xs text-muted-foreground">
                        {option.region}
                      </span>
                    )}
                  </span>
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {option.offset}
                  </span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
