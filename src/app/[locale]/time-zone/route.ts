import type { NextRequest } from "next/server";

import { zoneRoute } from "@/server/zone/zone-route";

// The browser's time zone, reported once per page load (components/zone).
// POST only.
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/[locale]/time-zone">,
) {
  return zoneRoute(request, (await params).locale);
}
