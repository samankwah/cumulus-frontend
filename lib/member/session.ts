import { SignJWT, jwtVerify } from "jose";

/* ------------------------------------------------------------------------------------------
 * Member sessions: the public visitors who signed up for the Weather Skill chat. A separate
 * cookie and claim shape from the admin session (lib/auth/session.ts), with its own audience, so a
 * member cookie can never pass as an admin one, and the other way round.
 * ------------------------------------------------------------------------------------------ */

export const MEMBER_COOKIE = "cumulus_member";
export const MEMBER_DAYS = 30;
const AUDIENCE = "cumulus-member";

export type MemberClaims = { mid: number; sv: number };

function secretKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    return null;
  }
  return new TextEncoder().encode(secret);
}

export async function signMemberSession(claims: MemberClaims) {
  const key = secretKey();
  if (!key) {
    throw new Error("SESSION_SECRET is not set (32+ characters)");
  }
  return new SignJWT({ ...claims, kind: "member" })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${MEMBER_DAYS}d`)
    .sign(key);
}

export async function verifyMemberSession(token: string | undefined): Promise<MemberClaims | null> {
  const key = secretKey();
  if (!token || !key) {
    return null;
  }
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"], audience: AUDIENCE });
    const { mid, sv, kind } = payload as { mid?: unknown; sv?: unknown; kind?: unknown };
    if (kind !== "member" || typeof mid !== "number" || typeof sv !== "number") {
      return null;
    }
    return { mid, sv };
  } catch {
    return null;
  }
}

/** Lax (not strict) so the link in the confirmation email arrives signed in. */
export function memberCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: MEMBER_DAYS * 24 * 60 * 60,
  };
}
