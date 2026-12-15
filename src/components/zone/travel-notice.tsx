"use client";

import { Plane } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { zoneCity } from "@/lib/zone/names";
import { keptValue } from "@/lib/zone/travel";
import { chooseZoneAction } from "@/server/zone/choose-action";

import { keepZone, useTravelOffer, zoneChosen } from "./zone-state";

/**
 * A calm note when the user picked a zone (MANUAL) and the browser is in one
 * that counts another time, as on a trip: switch to the browser's zone, or keep
 * the picked one. "Keep" is remembered in this browser for that pair of zones.
 * Shown after the browser's report has answered, so never on the server.
 */
export function TravelNotice() {
  const t = useTranslations("Settings.travel");
  const locale = useLocale();
  const travel = useTravelOffer();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  if (travel === null) return null;
  const { offer, zone } = travel;
  const here = zoneCity(offer);
  const picked = zoneCity(zone);

  function switchZone() {
    setFailed(false);
    startTransition(async () => {
      const result = await chooseZoneAction(
        { mode: "MANUAL", zone: offer },
        locale,
      );
      if (result.status === "saved") {
        zoneChosen({ zone: result.zone, mode: result.mode });
      } else {
        setFailed(true);
      }
    });
  }

  return (
    <section
      aria-labelledby="travel-notice-title"
      className="fixed inset-x-3 bottom-3 z-40 flex flex-col gap-3 rounded-[14px] border bg-surface p-4 text-sm shadow-raised sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[380px]"
    >
      <div className="flex gap-3">
        <Plane
          aria-hidden="true"
          className="mt-0.5 size-4 flex-none text-muted-foreground"
        />
        {/* Read out when it appears, without taking the focus. */}
        <div role="status" className="flex flex-col gap-1">
          <h2 id="travel-notice-title" className="font-semibold">
            {t("title")}
          </h2>
          <p className="text-[13px]/[19px] text-muted-foreground">
            {t("text", { here, picked })}
          </p>
          {failed && (
            <p className="text-[13px]/[19px] text-destructive">{t("failed")}</p>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          className="h-9 px-3.5 hover:bg-hover dark:hover:bg-hover"
          disabled={pending}
          onClick={() => keepZone(keptValue(zone, offer))}
        >
          {t("keep", { picked })}
        </Button>
        <Button
          variant="outline"
          className="h-9 border-border-strong bg-surface px-3.5 shadow-card hover:bg-hover dark:border-border-strong dark:bg-surface dark:hover:bg-hover"
          disabled={pending}
          onClick={switchZone}
        >
          {t("switch", { here })}
        </Button>
      </div>
    </section>
  );
}
