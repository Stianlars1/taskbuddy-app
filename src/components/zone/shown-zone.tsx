"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// A page that shows a day (the board) says which zone it was counted in; the
// browser's report (time-zone-report.tsx) says which zone the user's days are
// counted in now. When the two differ, the page is rendered again, once for
// each zone it shows: a render that comes back with the same zone (a browser
// that does not keep the cookie) is left as it is.
//
// Kept per document, not per page: the report is sent once per document.

/** The zone the shown page's day was counted in, or null: no day shown. */
let shown: string | null = null;
/** The zone from the report's last answer, or null before it. */
let current: string | null = null;
/** The function that renders the page again, of the page shown. */
let refresh: (() => void) | null = null;
/** The shown zone a new render was asked for since the last answer. */
let asked: string | null = null;

/** Asks for a new render when the shown day is counted in another zone. */
function check(): void {
  if (shown === null || current === null) return;
  if (shown === current || shown === asked) return;
  asked = shown;
  refresh?.();
}

/** The report's answer: the zone the user's days are counted in now. */
export function zoneAnswered(zone: string): void {
  current = zone;
  asked = null;
  check();
}

/**
 * Says which zone the page's day was counted in. Renders nothing. Rendered by
 * the page that counts the day, so it comes with every render of it.
 */
export function ZoneShown({ zone }: { zone: string }) {
  const router = useRouter();

  useEffect(() => {
    shown = zone;
    refresh = () => router.refresh();
    check();
    return () => {
      if (shown === zone) {
        shown = null;
        refresh = null;
      }
    };
  }, [zone, router]);

  return null;
}
