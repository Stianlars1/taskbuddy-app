import type { NextRequest } from "next/server";

import { signOut } from "@/server/session/sign-out";

// POST only: a link, an image or a prefetch must never sign anyone out. Next
// answers a GET with 405.
export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/[locale]/sign-out">,
) {
  // A form may say why the user leaves (`after`); a body that is no form
  // says nothing, and the user is signed out all the same.
  const form = await request.formData().catch(() => null);
  return signOut(
    {
      headers: request.headers,
      cookies: request.cookies,
      after: form?.get("after") ?? undefined,
    },
    (await params).locale,
  );
}
