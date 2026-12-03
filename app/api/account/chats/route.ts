import { NextResponse } from "next/server";

import { withMember } from "@/lib/member/api";
import { listMemberChats } from "@/lib/member/my-chats";
import { weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

/** The signed-in member's Weather Skill chats, on any device. */
export async function GET() {
  return withMember(async (member) => {
    try {
      const chats = await listMemberChats(weatherConfig(), member.id);
      return NextResponse.json({ chats }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
