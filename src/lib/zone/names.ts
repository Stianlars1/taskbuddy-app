// How a time zone is shown in the app: by its city ("Oslo", "New York"), with
// its offset ("GMT+1") and, for the search, its long name in the page's
// language ("sentraleuropeisk tid").

/**
 * The zone's distance from UTC at `at` (a timestamp, in milliseconds), in
 * minutes: Oslo in winter is 60.
 */
export function offsetMinutes(zone: string, at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((each) => each.type === type)?.value ?? 0);
  const wall = Date.UTC(
    part("year"),
    part("month") - 1,
    part("day"),
    part("hour"),
    part("minute"),
    part("second"),
  );
  // Seconds are dropped from `at` too: offsets are whole minutes.
  return Math.round((wall - Math.floor(at / 1000) * 1000) / 60_000);
}

/** The zone's city or place: the last part of its id, with spaces. */
export function zoneCity(zone: string): string {
  const last = zone.split("/").at(-1) ?? zone;
  return last.replaceAll("_", " ");
}

function zoneName(
  zone: string,
  locale: string,
  style: "shortOffset" | "longGeneric",
  at: number,
): string {
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      timeZone: zone,
      timeZoneName: style,
    }).formatToParts(at);
    return parts.find((part) => part.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** The zone's offset from UTC at `at`, as "GMT+1" ("GMT" for none). */
export function zoneOffset(zone: string, locale: string, at: number): string {
  return zoneName(zone, locale, "shortOffset", at);
}

export type ZoneOption = {
  id: string;
  city: string;
  /** The rest of the id: "Europe", "America/Argentina". Empty for "UTC". */
  region: string;
  offset: string;
  /** What the search matches: the id, the city and the long name. */
  keywords: string[];
};

/** One zone as the picker lists it. */
export function zoneOption(
  zone: string,
  locale: string,
  at: number,
): ZoneOption {
  const city = zoneCity(zone);
  return {
    id: zone,
    city,
    region: zone.split("/").slice(0, -1).join("/").replaceAll("_", " "),
    offset: zoneOffset(zone, locale, at),
    keywords: [zone, city, zoneName(zone, locale, "longGeneric", at)].filter(
      Boolean,
    ),
  };
}

/**
 * The zones to pick from: those this browser knows, and `extra` (the zone in
 * use, which an older browser may not list), sorted by offset, then by city.
 */
export function zoneOptions(
  locale: string,
  at: number,
  extra: readonly string[] = [],
): ZoneOption[] {
  let known: string[] = [];
  try {
    known = Intl.supportedValuesOf("timeZone");
  } catch {
    // An older browser: the zones in `extra` and UTC.
  }
  const ids = [...new Set([...known, ...extra, "UTC"])];
  return ids
    .map((id) => ({
      option: zoneOption(id, locale, at),
      minutes: offsetMinutes(id, at),
    }))
    .sort(
      (a, b) =>
        a.minutes - b.minutes ||
        a.option.city.localeCompare(b.option.city, locale),
    )
    .map(({ option }) => option);
}
