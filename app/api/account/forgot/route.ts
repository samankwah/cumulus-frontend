import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { takeAccountAction, visitorKey } from "@/lib/chat/server/rate-limit";
import { accountsReady } from "@/lib/member/api";
import { hasEmail } from "@/lib/member/email";
import { findMemberByEmail } from "@/lib/member/members";
import { emailResetLink } from "@/lib/member/routes";

const body = z.object({ email: z.string().trim().email().max(200) });

/** Emails a password reset link. Same reply whether or not the email has an account. */
export async function POST(request: Request) {
  if (!accountsReady() || !hasEmail()) {
    return jsonError(503, "Password reset is not available yet");
  }
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(400, "Enter a valid email");
  }
  if (!takeAccountAction(visitorKey(request.headers))) {
    return jsonError(429, "Too many attempts from this connection. Please try again in an hour.");
  }
  try {
    const member = await findMemberByEmail(parsed.data.email);
    if (member) {
      await emailResetLink(request, member);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[account forgot]", error);
    return jsonError(500, "Could not send the email. Please try again.");
  }
}
