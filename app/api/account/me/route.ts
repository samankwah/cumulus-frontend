import { NextResponse } from "next/server";

import { accountsReady } from "@/lib/member/api";
import { currentMember } from "@/lib/member/members";

export const dynamic = "force-dynamic";

/** The signed-in member, or null. Always 200, so the public chat panel's check stays quiet. */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  if (!accountsReady()) {
    return NextResponse.json({ member: null, available: false }, { headers });
  }
  try {
    const member = await currentMember();
    return NextResponse.json({ member: member ? { name: member.name, email: member.email } : null, available: true }, { headers });
  } catch (error) {
    console.error("[account me]", error);
    return NextResponse.json({ member: null, available: true }, { headers });
  }
}
