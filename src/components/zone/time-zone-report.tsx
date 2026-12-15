"use client";

import { useLocale } from "next-intl";
import { useEffect } from "react";

import { browserZone, reloadKey, writeBrowserZone } from "./browser-zone";
import { reportZone } from "./report";
import { zoneAnswered } from "./shown-zone";

// Once per document: the zone last reported, saved or not. Not per page: a
// move inside the app does not report, and a report that failed (signed out,
// the API down) is not sent again when the tab comes back in the same zone:
// the next document tries again.
let tried: string | null = null;
let busy = false;

/**
 * Tells the API the browser's time zone when the document is loaded, and again
 * when the tab comes back with another zone (the computer moved). The server
 * saves the answer in a cookie and answers the zone the user's days are now
 * counted in; a page that shows a day in another is rendered again
 * (shown-zone.tsx). Renders nothing.
 */
export function TimeZoneReport() {
  const locale = useLocale();

  useEffect(() => {
    async function report() {
      const zone = browserZone();
      if (zone === null || zone === tried || busy) return;
      busy = true;
      tried = zone;
      try {
        writeBrowserZone(zone);
        const answer = await reportZone(locale, zone);
        // Signed out or failed: the next document tries again.
        if (answer.status !== "saved") return;
        try {
          window.sessionStorage.removeItem(reloadKey);
        } catch {
          // Without storage the script before paint does not reload either.
        }
        zoneAnswered(answer.zone);
      } finally {
        busy = false;
        // The zone changed while this report was on its way: report the new
        // one. (A failed report of the same zone waits for the next document.)
        if (browserZone() !== zone) void report();
      }
    }

    void report();
    const onVisible = () => {
      if (document.visibilityState === "visible") void report();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [locale]);

  return null;
}
