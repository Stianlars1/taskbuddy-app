"use client";

import { beforePaint } from "./browser-zone";

/**
 * Writes the browser's time zone to its cookie before anything is painted, so
 * that the server renders the user's day (src/lib/zone/zone.ts). On a
 * signed-in page (`reload`), a page rendered without it is loaded again.
 *
 * A script that React adds to a document later is never run by the browser
 * (a move between pages); there it is plain text, which also keeps React from
 * warning about it.
 */
export function ZoneScript({ reload = false }: { reload?: boolean }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: beforePaint(reload) }}
    />
  );
}
