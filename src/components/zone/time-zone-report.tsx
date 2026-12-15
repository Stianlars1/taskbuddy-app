"use client";

import { useLocale } from "next-intl";
import { useEffect } from "react";

import { browserZone, reloadKey, writeBrowserZone } from "./browser-zone";
import { reportZone } from "./report";
import { zoneAnswered } from "./shown-zone";
import { zoneReported } from "./zone-state";

// Once per document: the zone last reported, saved or failed. Not per page: a
// move inside the app does not report, and a report that failed (the API
// down) is not sent again when the tab comes back in the same zone. A signed-
// out answer is forgotten, so a sign-in in this document reports.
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
        // Signed out: the report after the next sign-in, which can happen in
        // this document, tries again. Failed: the next document, or another
        // zone, tries again; a tab that comes back in the same zone does not.
        if (answer.status === "signedOut") tried = null;
        if (answer.status !== "saved") return;
        try {
          window.sessionStorage.removeItem(reloadKey);
        } catch {
          // Without storage the script before paint does not reload either.
        }
        zoneAnswered(answer.zone);
        zoneReported({ zone: answer.zone, mode: answer.mode });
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
