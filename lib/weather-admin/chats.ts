import type { ChatConfig } from "@/lib/chat/server/config";
import { stripContextBlock } from "@/lib/chat/context";
import { snapshotFromStored } from "@/lib/chat/server/stream";
import { call, getChat } from "@/lib/chat/server/upstream";
import type { ChatMessage } from "@/lib/chat/types";

import { accountUser } from "./account";

export type AccountChat = {
  id: string;
  title: string;
  updatedAt: number;
  team: boolean;
  ownerName: string;
  mine: boolean;
};

type RawChat = {
  id: string;
  title: string;
  updated_at: number;
  visibility?: string;
  user_id?: string;
  owner_name?: string;
};

/**
 * One page (up to 60) of the account's chats, newest first, private and team alike. Page 1 also
 * carries the pinned chats.
 */
export async function listAccountChats(
  config: ChatConfig,
  page: number,
): Promise<{ chats: AccountChat[]; pinned: AccountChat[]; more: boolean }> {
  const [raw, pinnedRaw, me] = await Promise.all([
    call<RawChat[]>(config, `/api/v1/chats/?page=${page}`),
    page === 1 ? call<RawChat[]>(config, "/api/v1/chats/pinned").catch(() => []) : Promise.resolve([]),
    accountUser(config),
  ]);
  const toChat = (chat: RawChat): AccountChat => ({
    id: chat.id,
    title: chat.title || "New chat",
    // Seconds upstream; milliseconds here, like the browser history.
    updatedAt: (chat.updated_at ?? 0) * 1000,
    team: chat.visibility === "organization",
    ownerName: chat.owner_name ?? "",
    mine: !chat.user_id || chat.user_id === me.id,
  });
  return { chats: raw.map(toChat), pinned: pinnedRaw.map(toChat), more: raw.length >= 50 };
}

/** The chat's current thread, as the panel shows messages. */
export async function loadAccountChat(
  config: ChatConfig,
  chatId: string,
): Promise<{ title: string; messages: ChatMessage[]; owner: string | null }> {
  const [chat, me] = await Promise.all([getChat(config, chatId), accountUser(config)]);
  const all = chat.chat?.history?.messages ?? {};
  const thread = [];
  const seen = new Set<string>();
  for (let id = chat.chat?.history?.currentId ?? null; id && all[id] && !seen.has(id); id = all[id].parentId) {
    seen.add(id);
    thread.unshift(all[id]);
  }
  const messages: ChatMessage[] = thread.map((message) =>
    message.role === "user"
      ? { role: "user", id: message.id, text: stripContextBlock(message.content ?? "") }
      : // A reply still being written shows as stopped here; the panel can't follow it from a list.
        { role: "assistant", ...snapshotFromStored(message.id, message.content ?? "", true, message.error ?? null), stopped: message.done === false },
  );
  // Someone else's team chat is shown read-only: Cumulus shouldn't add to a colleague's work.
  const owner = chat.user_id && chat.user_id !== me.id ? await ownerName(config, chatId) : null;
  return { title: chat.title || "New chat", messages, owner };
}

async function ownerName(config: ChatConfig, chatId: string): Promise<string> {
  for (let page = 1; page <= 3; page += 1) {
    const raw = await call<RawChat[]>(config, `/api/v1/chats/?page=${page}`).catch(() => []);
    const found = raw.find((chat) => chat.id === chatId);
    if (found) return found.owner_name || "a colleague";
    if (raw.length < 50) break;
  }
  return "a colleague";
}

/** How long a public share link works. */
export const SHARE_DAYS = 30;

export type ChatAction =
  | { action: "rename"; title: string }
  | { action: "pin" }
  | { action: "archive" }
  | { action: "visibility"; team: boolean }
  | { action: "share" };

/** Returns a share link for "share"; nothing otherwise. */
export async function changeAccountChat(config: ChatConfig, chatId: string, change: ChatAction): Promise<{ url?: string }> {
  const base = `/api/v1/chats/${chatId}`;
  switch (change.action) {
    case "rename":
      await call(config, base, { method: "POST", body: JSON.stringify({ chat: { title: change.title } }) });
      return {};
    case "pin":
      await call(config, `${base}/pin`, { method: "POST" });
      return {};
    case "archive":
      await call(config, `${base}/archive`, { method: "POST" });
      return {};
    case "visibility":
      await call(config, `${base}/visibility`, {
        method: "POST",
        body: JSON.stringify({ visibility: change.team ? "organization" : "private" }),
      });
      return {};
    case "share": {
      const result = await call<{ id?: string; share_id?: string }>(config, `${base}/share`, {
        method: "POST",
        body: JSON.stringify({ expires_in_days: SHARE_DAYS }),
      });
      const shareId = result.share_id ?? result.id;
      return shareId ? { url: `${config.baseUrl}/s/${shareId}` } : {};
    }
  }
}

export async function deleteAccountChat(config: ChatConfig, chatId: string): Promise<void> {
  await call(config, `/api/v1/chats/${chatId}`, { method: "DELETE" });
}
