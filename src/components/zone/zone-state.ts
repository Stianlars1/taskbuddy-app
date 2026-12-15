import { useSyncExternalStore } from "react";

import { keptKey, travelOffer } from "@/lib/zone/travel";
import type { ZoneMode } from "@/lib/zone/zone";

import { browserZone } from "./browser-zone";
import { zoneAnswered } from "./shown-zone";

// What this document knows of the user's zone: the report's answer
// (time-zone-report.tsx), then any choice made in it (Settings, the travel
// notice). Kept per document, as the report is.

export type KnownZone = { zone: string; mode: ZoneMode };

let known: KnownZone | null = null;
/** What "keep" remembered (travel notice), once read; `undefined` before. */
let kept: string | null | undefined;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** The report's answer: the zone in use and whether the user picked it. */
export function zoneReported(next: KnownZone): void {
  known = next;
  emit();
}

/**
 * A choice the user made in this document. A page that shows a day in
 * another zone is rendered again by the choice itself (a server action that
 * sets the cookie), so the shown zone is told the new one too: no second render.
 */
export function zoneChosen(next: KnownZone): void {
  zoneAnswered(next.zone);
  zoneReported(next);
}

/** "Keep" for the travel notice: remembered in this browser. */
export function keepZone(value: string): void {
  try {
    window.localStorage.setItem(keptKey, value);
  } catch {
    // Without storage the notice is hidden for this document only.
  }
  kept = value;
  emit();
}

function readKept(): string | null {
  if (kept === undefined) {
    try {
      kept = window.localStorage.getItem(keptKey);
    } catch {
      kept = null;
    }
  }
  return kept;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // The computer moved while the tab was away: the browser's zone is another.
  document.addEventListener("visibilitychange", listener);
  return () => {
    listeners.delete(listener);
    document.removeEventListener("visibilitychange", listener);
  };
}

/** The zone the travel notice offers, or null: see `travelOffer`. */
function offer(): string | null {
  if (known === null) return null;
  return travelOffer({
    ...known,
    browser: browserZone(),
    kept: readKept(),
    at: Date.now(),
  });
}

/** For the travel notice: the zone to offer and the zone in use. */
export function useTravelOffer(): { offer: string; zone: string } | null {
  const offered = useSyncExternalStore(subscribe, offer, () => null);
  return offered === null || known === null
    ? null
    : { offer: offered, zone: known.zone };
}

/** For Settings: the zone this document knows of, or null before the report. */
export function useKnownZone(): KnownZone | null {
  return useSyncExternalStore(
    subscribe,
    () => known,
    () => null,
  );
}
