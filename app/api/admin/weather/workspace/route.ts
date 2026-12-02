import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";
import { weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";
import { listModels, listSkills, listTools } from "@/lib/weather-admin/workspace";

export const dynamic = "force-dynamic";

/** The organization's skills, tools and models (read only). */
export async function GET() {
  return withUser(async () => {
    try {
      const config = weatherConfig();
      const [skills, tools, models] = await Promise.all([listSkills(config), listTools(config), listModels(config)]);
      return NextResponse.json({ skills, tools, models }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
