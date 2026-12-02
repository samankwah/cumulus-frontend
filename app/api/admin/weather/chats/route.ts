import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";
import { weatherConfig } from "@/lib/weather-admin/account";
import { listMyChats } from "@/lib/weather-admin/my-chats";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

/** The chats the signed-in person started in the Weather Skill panel (not the whole account's). */
export async function GET() {
  return withUser(async (user) => {
    try {
      const mine = await listMyChats(weatherConfig(), user.id);
      return NextResponse.json({ ...mine, more: false }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
