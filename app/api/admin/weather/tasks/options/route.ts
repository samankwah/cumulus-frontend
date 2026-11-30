import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";
import { weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";
import { taskOptions } from "@/lib/weather-admin/tasks";

export const dynamic = "force-dynamic";

/** Runner sizes and installed skills for the task form. */
export async function GET() {
  return withUser(async () => {
    try {
      return NextResponse.json(await taskOptions(weatherConfig()), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
