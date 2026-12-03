import { NextResponse } from "next/server";

import { sendResetEmail, sendVerifyEmail, siteOrigin } from "@/lib/member/email";
import type { Member } from "@/lib/member/members";
import { MEMBER_COOKIE, memberCookieOptions, signMemberSession } from "@/lib/member/session";
import { issueToken } from "@/lib/member/tokens";

/* Shared pieces of the /api/account route handlers. */

/** A JSON reply that also signs the member in on this browser. */
export async function signedIn(member: Member, body: Record<string, unknown> = {}) {
  const response = NextResponse.json({ member: { name: member.name, email: member.email }, ...body });
  response.cookies.set(MEMBER_COOKIE, await signMemberSession({ mid: member.id, sv: member.sessionVersion }), memberCookieOptions());
  return response;
}

export function signedOut(body: Record<string, unknown> = { ok: true }) {
  const response = NextResponse.json(body);
  response.cookies.set(MEMBER_COOKIE, "", { ...memberCookieOptions(), maxAge: 0 });
  return response;
}

/**
 * Email links open a page (not the API), and the page posts the token after a click. Mail
 * scanners that open every link would otherwise use up the token before the person does.
 */
export async function emailVerifyLink(request: Request, member: Member) {
  const token = await issueToken(member.id, "verify");
  await sendVerifyEmail(member.email, member.name, `${siteOrigin(request)}/account/verify?token=${token}`);
}

export async function emailResetLink(request: Request, member: Member) {
  const token = await issueToken(member.id, "reset");
  await sendResetEmail(member.email, member.name, `${siteOrigin(request)}/account/reset?token=${token}`);
}
