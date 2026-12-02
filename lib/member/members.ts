import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";

import { MIN_PASSWORD_LENGTH, hashPassword, normaliseEmail } from "@/lib/auth/users";
import { requireDb } from "@/lib/db/client";
import { members } from "@/lib/db/schema";
import type { MemberRow } from "@/lib/db/schema";
import { MEMBER_COOKIE, verifyMemberSession } from "@/lib/member/session";

/* ------------------------------------------------------------------------------------------
 * Public members (server only): sign-up, login with lock-out, and the signed-in member.
 * Same rules as the admin users in lib/auth/users.ts, but a separate table.
 * ------------------------------------------------------------------------------------------ */

export { MIN_PASSWORD_LENGTH };
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
let dummyHash: Promise<string> | null = null;

export type Member = { id: number; email: string; name: string; sessionVersion: number; verified: boolean };

function toMember(row: MemberRow): Member {
  return { id: row.id, email: row.email, name: row.name, sessionVersion: row.sessionVersion, verified: row.emailVerifiedAt !== null };
}

export async function findMemberByEmail(email: string): Promise<Member | null> {
  const [row] = await requireDb().select().from(members).where(eq(members.email, normaliseEmail(email)));
  return row ? toMember(row) : null;
}

/** Creates an unconfirmed member; null when the email is already taken. */
export async function createMember(input: { email: string; name: string; password: string }): Promise<Member | null> {
  const [row] = await requireDb()
    .insert(members)
    .values({ email: normaliseEmail(input.email), name: input.name.trim(), passwordHash: await hashPassword(input.password) })
    .onConflictDoNothing()
    .returning();
  return row ? toMember(row) : null;
}

export type MemberLoginResult =
  | { ok: true; member: Member }
  | { ok: false; reason: "invalid" | "locked" | "unverified"; minutes?: number };

export async function checkMemberLogin(email: string, password: string): Promise<MemberLoginResult> {
  const db = requireDb();
  const [row] = await db.select().from(members).where(eq(members.email, normaliseEmail(email)));
  if (!row) {
    dummyHash ??= bcrypt.hash("not-a-real-password", 12);
    await bcrypt.compare(password, await dummyHash);
    return { ok: false, reason: "invalid" };
  }
  if (row.lockedUntil && row.lockedUntil > new Date()) {
    return { ok: false, reason: "locked", minutes: Math.ceil((row.lockedUntil.getTime() - Date.now()) / 60_000) };
  }
  if (!(await bcrypt.compare(password, row.passwordHash))) {
    const failed = row.failedLogins + 1;
    const lock = failed >= MAX_FAILED_LOGINS;
    await db
      .update(members)
      .set({ failedLogins: lock ? 0 : failed, lockedUntil: lock ? new Date(Date.now() + LOCK_MINUTES * 60_000) : row.lockedUntil })
      .where(eq(members.id, row.id));
    return lock ? { ok: false, reason: "locked", minutes: LOCK_MINUTES } : { ok: false, reason: "invalid" };
  }
  // Checked only after the right password, so this does not tell strangers which emails signed up.
  if (!row.emailVerifiedAt) {
    return { ok: false, reason: "unverified" };
  }
  const [updated] = await db
    .update(members)
    .set({ failedLogins: 0, lockedUntil: null, lastLoginAt: sql`now()` })
    .where(eq(members.id, row.id))
    .returning();
  return { ok: true, member: toMember(updated) };
}

/** The signed-in member, re-checked against the database; null if signed out or signed out everywhere. */
export async function currentMember(): Promise<Member | null> {
  const claims = await verifyMemberSession(cookies().get(MEMBER_COOKIE)?.value);
  if (!claims) {
    return null;
  }
  const [row] = await requireDb().select().from(members).where(eq(members.id, claims.mid));
  if (!row || !row.emailVerifiedAt || row.sessionVersion !== claims.sv) {
    return null;
  }
  return toMember(row);
}

export async function markVerified(id: number): Promise<Member | null> {
  const [row] = await requireDb()
    .update(members)
    .set({ emailVerifiedAt: sql`coalesce(${members.emailVerifiedAt}, now())`, lastLoginAt: sql`now()` })
    .where(eq(members.id, id))
    .returning();
  return row ? toMember(row) : null;
}

/** New password; signs the member out of every other browser. Opening a reset link also proves the email. */
export async function setMemberPassword(id: number, password: string): Promise<Member | null> {
  const [row] = await requireDb()
    .update(members)
    .set({
      passwordHash: await hashPassword(password),
      failedLogins: 0,
      lockedUntil: null,
      emailVerifiedAt: sql`coalesce(${members.emailVerifiedAt}, now())`,
      sessionVersion: sql`${members.sessionVersion} + 1`,
    })
    .where(eq(members.id, id))
    .returning();
  return row ? toMember(row) : null;
}

/** Re-checks a signed-in member's password before something that cannot be undone. */
export async function checkMemberPassword(id: number, password: string) {
  const [row] = await requireDb().select({ hash: members.passwordHash }).from(members).where(eq(members.id, id));
  return row ? bcrypt.compare(password, row.hash) : false;
}

export async function deleteMember(id: number) {
  const [row] = await requireDb().delete(members).where(eq(members.id, id)).returning({ id: members.id });
  return Boolean(row);
}
