import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";

export const dynamic = "force-dynamic";

/** Tells the chat panel whether a Cumulus admin is signed in (401 when not), and their role. */
export async function GET() {
  return withUser(async (user) =>
    NextResponse.json({ name: user.name, role: user.role }, { headers: { "Cache-Control": "private, no-store" } }),
  );
}
