import type { ChatMessage } from "./types";

/**
 * Past conversations, kept in this browser only (localStorage), for the sidebar of the wide panel.
 * Each keeps its token, so a chat from the last day can carry on; older ones can still be read.
 */

export type Rating = 1 | -1;

export type HistoryEntry = {
  id: string;
  title: string;
  token: string | null;
  messages: ChatMessage[];
  ratings: Record<string, Rating>;
  updatedAt: number;
};

const KEY = "cumulus-chat-history";
const MAX_CHATS = 30;

export function newChatId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `c-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function titleFor(messages: ChatMessage[]): string {
  const first = messages.find((message) => message.role === "user");
  const text = first?.role === "user" ? first.text.replace(/\s+/g, " ").trim() : "";
  return text.length > 80 ? `${text.slice(0, 79)}…` : text || "New chat";
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { v?: number; chats?: HistoryEntry[] };
    if (parsed?.v !== 1 || !Array.isArray(parsed.chats)) return [];
    return parsed.chats.filter((chat) => chat && typeof chat.id === "string" && Array.isArray(chat.messages));
  } catch {
    return [];
  }
}

function write(chats: HistoryEntry[]): HistoryEntry[] {
  let list = chats.slice(0, MAX_CHATS);
  // When the browser's storage is full, drop the oldest chats until it fits.
  while (list.length) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ v: 1, chats: list }));
      return list;
    } catch {
      if (list.length === 1) break;
      list = list.slice(0, Math.ceil(list.length / 2));
    }
  }
  return list;
}

/** Adds or replaces one chat (newest first). Returns the new list. */
export function upsertHistory(entry: HistoryEntry): HistoryEntry[] {
  const rest = loadHistory().filter((chat) => chat.id !== entry.id);
  return write([entry, ...rest]);
}

export function removeHistory(id: string): HistoryEntry[] {
  return write(loadHistory().filter((chat) => chat.id !== id));
}

/** Sidebar groups, as on chat.weather-skills.org. */
export function groupLabel(updatedAt: number, now = Date.now()): string {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  const day = 24 * 60 * 60 * 1000;
  if (updatedAt >= today) return "Today";
  if (updatedAt >= today - day) return "Yesterday";
  if (updatedAt >= today - 7 * day) return "Previous 7 days";
  if (updatedAt >= today - 30 * day) return "Previous 30 days";
  return "Older";
}
