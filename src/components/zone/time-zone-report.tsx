"use client";

import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import {
  browserZone,
  reloadKey,
  renderedWithoutZone,
  writeBrowserZone,
} from "./browser-zone";
import { reportZone } from "./report";

// Once per document: the zone last reported, and the browser zone the page
// was last rendered for. Not per page: a move inside the app does not report.
let reported: string | null = null;
let renderedFor: string | null = null;
let busy = false;

/**
 * Tells the API the browser's time zone when the document is loaded, and again
 * when the tab comes back with another zone (the computer moved). The server
 * saves the answer in a cookie; when the page's day may be wrong, it is
 * rendered again. Renders nothing.
 */
export function TimeZoneReport() {
  const locale = useLocale();
  const router = useRouter();

  useEffect(() => {
    // The script before paint made the cookie this zone, or loaded the page
    // again: the page was rendered for it. When it could not load the page
    // again, the page was rendered for none, and the first report renders it.
    renderedFor ??= renderedWithoutZone() ? "" : browserZone();

    async function report() {
      const zone = browserZone();
      if (zone === null || zone === reported || busy) return;
      busy = true;
      try {
        writeBrowserZone(zone);
        const answer = await reportZone(locale, zone);
        // Signed out or failed: the next document tries again.
        if (answer.status !== "saved") return;
        reported = zone;
        try {
          window.sessionStorage.removeItem(reloadKey);
        } catch {
          // Without storage the script before paint does not reload either.
        }
        if (answer.changed || zone !== renderedFor) {
          renderedFor = zone;
          router.refresh();
        }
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
  }, [locale, router]);

  return null;
}
