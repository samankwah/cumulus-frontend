import { NextResponse } from "next/server";

import { withMember } from "@/lib/member/api";
import { memberUsageSummary } from "@/lib/member/my-chats";

export const dynamic = "force-dynamic";

/** The member's own question counts (today and this month) and daily cap. No spend, nothing about the organization. */
export async function GET() {
  return withMember(async (member) =>
    NextResponse.json(await memberUsageSummary(member.id), { headers: { "Cache-Control": "private, no-store" } }),
  );
}
