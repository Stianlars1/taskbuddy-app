import type { NextRequest } from "next/server";

import { searchRoute } from "@/server/search/search-route";

// The search palette's questions (components/search). POST only: the query is
// the user's own words, and stays out of this app's addresses and the logs that
// keep them. (The API takes it in its address, between the two servers.)
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/[locale]/task-search">,
) {
  return searchRoute(request, (await params).locale);
}
