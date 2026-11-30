import { NextResponse } from "next/server";

import { withUser } from "@/lib/auth/api";
import { weatherConfig } from "@/lib/weather-admin/account";
import { listAccountChats } from "@/lib/weather-admin/chats";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

/** The account's private and team chats, a page at a time. */
export async function GET(request: Request) {
  return withUser(async () => {
    const page = Math.min(100, Math.max(1, Number(new URL(request.url).searchParams.get("page")) || 1));
    try {
      return NextResponse.json(await listAccountChats(weatherConfig(), page), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
