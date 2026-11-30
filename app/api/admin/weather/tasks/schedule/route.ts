import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";
import { parseSchedule } from "@/lib/weather-admin/tasks";

export const dynamic = "force-dynamic";

const schema = z.object({ schedule: z.string().trim().min(1).max(200) }).strict();

/** Previews a schedule typed in plain English: returns its cron, or null when not understood. */
export async function POST(request: Request) {
  return withUser(async () => {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return jsonError(400, "Bad request");
    try {
      return NextResponse.json({ cron: await parseSchedule(weatherConfig(), parsed.data.schedule) });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
