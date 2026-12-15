import { z } from "zod";

/**
 * The answers of the app's time-zone route (`/<locale>/time-zone`).
 * `changed`: the zone the user's pages are counted in is not the one the page
 * was rendered with, so the page shows another day than it should.
 */
export const zoneAnswerSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("saved"), changed: z.boolean() }),
  z.object({ status: z.literal("signedOut") }),
  z.object({ status: z.literal("invalid") }),
  z.object({ status: z.literal("failed") }),
]);

export type ZoneRouteAnswer = z.output<typeof zoneAnswerSchema>;
