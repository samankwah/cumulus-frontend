import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";
import { weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";
import { orgDetails } from "@/lib/weather-admin/workspace";

export const dynamic = "force-dynamic";

/** The organization's limit, this month's spend and its members (read only). */
export async function GET() {
  return withUser(async () => {
    try {
      return NextResponse.json(await orgDetails(weatherConfig()), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
