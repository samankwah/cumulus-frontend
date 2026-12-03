import { and, desc, eq, sql } from "drizzle-orm";

import type { ChatConfig } from "@/lib/chat/server/config";
import { call } from "@/lib/chat/server/upstream";
import { requireDb } from "@/lib/db/client";
import { memberChats, memberUsage } from "@/lib/db/schema";

/**
 * A member's Weather Skill chats and daily question count. Every chat lives in the one shared
 * Weather Skills account; this table is what makes a member's list theirs on every device. Pins
 * are kept here (pinning upstream would pin for the whole shared account). Server only.
 */

const MAX_LISTED = 100;

export type MemberChat = { id: string; title: string; updatedAt: number; pinned: boolean };

export async function recordMemberChat(memberId: number, chatId: string, title: string): Promise<void> {
  await requireDb()
    .insert(memberChats)
    .values({ memberId, chatId, title })
    .onConflictDoUpdate({ target: [memberChats.memberId, memberChats.chatId], set: { updatedAt: sql`now()` } });
}

/** Adds an earlier chat from this browser's history with its own date; one already listed is left alone. */
export async function importMemberChat(memberId: number, chatId: string, title: string, updatedAt: Date): Promise<void> {
  await requireDb().insert(memberChats).values({ memberId, chatId, title, createdAt: updatedAt, updatedAt }).onConflictDoNothing();
}

export async function ownsMemberChat(memberId: number, chatId: string): Promise<boolean> {
  const rows = await requireDb()
    .select({ id: memberChats.id })
    .from(memberChats)
    .where(and(eq(memberChats.memberId, memberId), eq(memberChats.chatId, chatId)))
    .limit(1);
  return rows.length > 0;
}

export async function changeMemberChat(memberId: number, chatId: string, change: { title?: string; pinned?: boolean }): Promise<void> {
  await requireDb()
    .update(memberChats)
    .set(change)
    .where(and(eq(memberChats.memberId, memberId), eq(memberChats.chatId, chatId)));
}

export async function forgetMemberChat(memberId: number, chatId: string): Promise<void> {
  await requireDb().delete(memberChats).where(and(eq(memberChats.memberId, memberId), eq(memberChats.chatId, chatId)));
}

type RawChat = { id: string; title?: string; updated_at?: number };

/** The member's chats, newest first, with the title Weather Skills generated when there is one. */
export async function listMemberChats(config: ChatConfig, memberId: number): Promise<MemberChat[]> {
  const rows = await requireDb()
    .select()
    .from(memberChats)
    .where(eq(memberChats.memberId, memberId))
    .orderBy(desc(memberChats.updatedAt))
    .limit(MAX_LISTED);
  if (!rows.length) return [];
  const recent = await call<RawChat[]>(config, "/api/v1/chats/?page=1").catch(() => [] as RawChat[]);
  const upstream = new Map((Array.isArray(recent) ? recent : []).map((chat) => [chat.id, chat]));
  return rows.map((row) => {
    const live = upstream.get(row.chatId);
    // A title still at the placeholder means Weather Skills hasn't named it yet.
    const title = live?.title && live.title !== "Cumulus visitor" ? live.title : row.title;
    return {
      id: row.chatId,
      title,
      updatedAt: Math.max(row.updatedAt.getTime(), (live?.updated_at ?? 0) * 1000),
      pinned: row.pinned,
    };
  });
}

/* Daily questions ------------------------------------------------------------------------------ */

/** Questions a member may ask per day (UTC), on top of the per-connection limits every visitor has. */
export function dailyQuestionCap() {
  const value = Number(process.env.MEMBER_DAILY_QUESTIONS);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 40;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

/** Counts one question if the member is under today's cap; false when they have reached it. */
export async function takeMemberQuestion(memberId: number): Promise<boolean> {
  const rows = await requireDb()
    .insert(memberUsage)
    .values({ memberId, day: today(), questions: 1 })
    .onConflictDoUpdate({
      target: [memberUsage.memberId, memberUsage.day],
      set: { questions: sql`${memberUsage.questions} + 1` },
      setWhere: sql`${memberUsage.questions} < ${dailyQuestionCap()}`,
    })
    .returning({ questions: memberUsage.questions });
  return rows.length > 0;
}

/** Gives back a question that never reached the assistant (it failed to start). */
export async function refundMemberQuestion(memberId: number): Promise<void> {
  await requireDb()
    .update(memberUsage)
    .set({ questions: sql`greatest(${memberUsage.questions} - 1, 0)` })
    .where(and(eq(memberUsage.memberId, memberId), eq(memberUsage.day, today())));
}

export async function memberUsageSummary(memberId: number): Promise<{ today: number; month: number; dailyCap: number }> {
  const day = today();
  const [row] = await requireDb()
    .select({
      today: sql<number>`coalesce(sum(case when ${memberUsage.day} = ${day} then ${memberUsage.questions} else 0 end), 0)::int`,
      month: sql<number>`coalesce(sum(${memberUsage.questions}), 0)::int`,
    })
    .from(memberUsage)
    .where(and(eq(memberUsage.memberId, memberId), sql`${memberUsage.day} like ${`${day.slice(0, 7)}-%`}`));
  return { today: row?.today ?? 0, month: row?.month ?? 0, dailyCap: dailyQuestionCap() };
}
