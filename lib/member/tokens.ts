import { createHash, randomBytes } from "node:crypto";

import { and, eq, gt, isNull, sql } from "drizzle-orm";

import { requireDb } from "@/lib/db/client";
import { memberTokens } from "@/lib/db/schema";

/* One-time email links. The link carries a random token; the database keeps only its sha256. */

export type TokenKind = "verify" | "reset";
const LIFETIME_MINUTES: Record<TokenKind, number> = { verify: 24 * 60, reset: 60 };

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Issues a new link token, cancelling any earlier unused one of the same kind. */
export async function issueToken(memberId: number, kind: TokenKind): Promise<string> {
  const db = requireDb();
  await db
    .update(memberTokens)
    .set({ usedAt: sql`now()` })
    .where(and(eq(memberTokens.memberId, memberId), eq(memberTokens.kind, kind), isNull(memberTokens.usedAt)));
  const token = randomBytes(32).toString("base64url");
  await db.insert(memberTokens).values({
    memberId,
    kind,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + LIFETIME_MINUTES[kind] * 60_000),
  });
  return token;
}

/** Uses a token once; returns its member id, or null if unknown, used, expired or the wrong kind. */
export async function redeemToken(token: string, kind: TokenKind): Promise<number | null> {
  if (!token || token.length > 100) {
    return null;
  }
  const [row] = await requireDb()
    .update(memberTokens)
    .set({ usedAt: sql`now()` })
    .where(
      and(
        eq(memberTokens.tokenHash, hashToken(token)),
        eq(memberTokens.kind, kind),
        isNull(memberTokens.usedAt),
        gt(memberTokens.expiresAt, sql`now()`),
      ),
    )
    .returning({ memberId: memberTokens.memberId });
  return row?.memberId ?? null;
}
