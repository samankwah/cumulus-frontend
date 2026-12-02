import { and, desc, eq, sql } from "drizzle-orm";

import type { ChatConfig } from "@/lib/chat/server/config";
import { call } from "@/lib/chat/server/upstream";
import { requireDb } from "@/lib/db/client";
import { weatherChats, weatherTasks } from "@/lib/db/schema";

import type { AccountChat } from "./chats";

/**
 * The Weather Skill chats each Cumulus admin started in the map's panel. Every chat lives in the one
 * shared Weather Skills account, so this table is what keeps a person's sidebar to their own chats.
 * Server only.
 */

const MAX_LISTED = 100;

/** The first question, on one line, as the title until Weather Skills generates a better one. */
export function titleFromQuestion(question: string): string {
  const text = question.replace(/\s+/g, " ").trim();
  return text.length > 80 ? `${text.slice(0, 79)}…` : text || "New chat";
}

/** Records (or touches) a chat for its person. `title` is only used for a new record. */
export async function recordChat(userId: number, chatId: string, title: string): Promise<void> {
  await requireDb()
    .insert(weatherChats)
    .values({ userId, chatId, title })
    .onConflictDoUpdate({ target: [weatherChats.userId, weatherChats.chatId], set: { updatedAt: sql`now()` } });
}

/** Adds an earlier chat with its own date; one already in the list is left as it is. */
export async function importChat(userId: number, chatId: string, title: string, updatedAt: Date): Promise<void> {
  await requireDb().insert(weatherChats).values({ userId, chatId, title, createdAt: updatedAt, updatedAt }).onConflictDoNothing();
}

export async function ownsChat(userId: number, chatId: string): Promise<boolean> {
  const rows = await requireDb()
    .select({ id: weatherChats.id })
    .from(weatherChats)
    .where(and(eq(weatherChats.userId, userId), eq(weatherChats.chatId, chatId)))
    .limit(1);
  return rows.length > 0;
}

export async function renameMyChat(userId: number, chatId: string, title: string): Promise<void> {
  await requireDb()
    .update(weatherChats)
    .set({ title })
    .where(and(eq(weatherChats.userId, userId), eq(weatherChats.chatId, chatId)));
}

export async function forgetMyChat(userId: number, chatId: string): Promise<void> {
  await requireDb().delete(weatherChats).where(and(eq(weatherChats.userId, userId), eq(weatherChats.chatId, chatId)));
}

type RawChat = { id: string; title?: string; updated_at?: number; visibility?: string };

/**
 * The person's chats, newest first, with the titles and sharing Weather Skills has now (one call
 * for the recent page of the account, falling back to the stored title).
 */
export async function listMyChats(config: ChatConfig, userId: number): Promise<{ chats: AccountChat[]; pinned: AccountChat[] }> {
  const rows = await requireDb()
    .select()
    .from(weatherChats)
    .where(eq(weatherChats.userId, userId))
    .orderBy(desc(weatherChats.updatedAt))
    .limit(MAX_LISTED);
  if (!rows.length) return { chats: [], pinned: [] };

  const [recent, pinnedRaw] = await Promise.all([
    call<RawChat[]>(config, "/api/v1/chats/?page=1").catch(() => [] as RawChat[]),
    call<RawChat[]>(config, "/api/v1/chats/pinned").catch(() => [] as RawChat[]),
  ]);
  const upstream = new Map([...recent, ...pinnedRaw].map((chat) => [chat.id, chat]));
  const pinnedIds = new Set(pinnedRaw.map((chat) => chat.id));

  const chats: AccountChat[] = rows.map((row) => {
    const live = upstream.get(row.chatId);
    // A title still at the placeholder means Weather Skills hasn't named it yet.
    const title = live?.title && live.title !== "Cumulus visitor" ? live.title : row.title;
    return {
      id: row.chatId,
      title,
      updatedAt: Math.max(row.updatedAt.getTime(), (live?.updated_at ?? 0) * 1000),
      team: live?.visibility === "organization",
      ownerName: "",
      mine: true,
    };
  });
  return { chats, pinned: chats.filter((chat) => pinnedIds.has(chat.id)) };
}

/* Scheduled tasks made in the panel ----------------------------------------------------------- */

export async function recordTask(userId: number, taskId: string): Promise<void> {
  await requireDb().insert(weatherTasks).values({ userId, taskId }).onConflictDoNothing();
}

export async function myTaskIds(userId: number): Promise<Set<string>> {
  const rows = await requireDb().select({ taskId: weatherTasks.taskId }).from(weatherTasks).where(eq(weatherTasks.userId, userId));
  return new Set(rows.map((row) => row.taskId));
}

export async function ownsTask(userId: number, taskId: string): Promise<boolean> {
  const rows = await requireDb()
    .select({ id: weatherTasks.id })
    .from(weatherTasks)
    .where(and(eq(weatherTasks.userId, userId), eq(weatherTasks.taskId, taskId)))
    .limit(1);
  return rows.length > 0;
}

export async function forgetTask(userId: number, taskId: string): Promise<void> {
  await requireDb().delete(weatherTasks).where(and(eq(weatherTasks.userId, userId), eq(weatherTasks.taskId, taskId)));
}
