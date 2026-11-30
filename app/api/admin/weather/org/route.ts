import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";
import { orgSummary, weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

/** The Weather Skills organization the chat runs in, with this month's spend. */
export async function GET() {
  return withUser(async () => {
    try {
      return NextResponse.json({ org: await orgSummary(weatherConfig()) }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
