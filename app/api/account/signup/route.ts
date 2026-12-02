import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { takeAccountAction, visitorKey } from "@/lib/chat/server/rate-limit";
import { accountsReady } from "@/lib/member/api";
import { hasEmail } from "@/lib/member/email";
import { MIN_PASSWORD_LENGTH, createMember, findMemberByEmail } from "@/lib/member/members";
import { emailVerifyLink } from "@/lib/member/routes";

const body = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(200),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(200),
});

/**
 * Creates an unconfirmed account and emails the confirm link. The reply is the same whether or
 * not the email already had an account, so the form does not reveal who signed up.
 */
export async function POST(request: Request) {
  if (!accountsReady() || !hasEmail()) {
    return jsonError(503, "Sign-up is not available yet");
  }
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(400, `Enter your name, a valid email and a password of at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (!takeAccountAction(visitorKey(request.headers))) {
    return jsonError(429, "Too many attempts from this connection. Please try again in an hour.");
  }
  try {
    const created = await createMember(parsed.data);
    const member = created ?? (await findMemberByEmail(parsed.data.email));
    // A confirmed account gets no email here; its owner can sign in or reset the password.
    if (member && !member.verified) {
      await emailVerifyLink(request, member);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[account signup]", error);
    return jsonError(500, "Could not create the account or send the email. Please try again.");
  }
}
