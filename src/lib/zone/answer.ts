import { z } from "zod";

/**
 * The answers of the app's time-zone route (`/<locale>/time-zone`).
 * `saved.zone`: the zone the user's days are counted in from now on, the one
 * the next render uses. A page that shows a day counted in another is
 * rendered again (components/zone/shown-zone.tsx). `saved.mode`: MANUAL when
 * the user picked that zone, which the travel notice needs.
 */
export const zoneAnswerSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("saved"),
    zone: z.string(),
    mode: z.enum(["AUTO", "MANUAL"]),
  }),
  z.object({ status: z.literal("signedOut") }),
  z.object({ status: z.literal("invalid") }),
  z.object({ status: z.literal("failed") }),
]);

export type ZoneRouteAnswer = z.output<typeof zoneAnswerSchema>;
