import { randomUUID } from "node:crypto";

import type { ChatConfig } from "./config";

/**
 * REST calls to Weather Skills (an Open WebUI fork). A reply is produced by a background task that
 * reports over socket.io (see ./socket.ts); these calls create chats, start turns, read the stored
 * chat, stop a task and fetch files the agent wrote.
 */

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "UpstreamError";
  }
}

/** The workspace header the Weather Skills web app sends on every request. */
function orgHeader(config: ChatConfig): Record<string, string> {
  return config.organizationId ? { "X-Organization-Id": config.organizationId } : {};
}

export async function call<T>(config: ChatConfig, path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 20_000, ...rest } = init;
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...rest,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      Accept: "application/json",
      ...orgHeader(config),
      ...(rest.body ? { "Content-Type": "application/json" } : {}),
      ...rest.headers,
    },
    signal: rest.signal ?? AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    // Upstream text is logged, never shown to visitors.
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    console.error(`[chat] upstream ${init.method ?? "GET"} ${path.split("?")[0]} -> ${response.status} ${detail}`);
    throw new UpstreamError(`Weather Skills answered ${response.status}`, response.status);
  }
  return (await response.json()) as T;
}

export type UpstreamMessage = {
  id: string;
  parentId: string | null;
  childrenIds?: string[];
  role: "user" | "assistant";
  content: string;
  done?: boolean;
  error?: { content?: string } | null;
  timestamp?: number;
};

export type UpstreamChat = {
  id: string;
  title: string;
  user_id?: string;
  meta?: { revision?: number };
  chat: {
    history: { messages: Record<string, UpstreamMessage>; currentId: string | null };
  };
};

export type UpstreamTool = { id: string; name: string; description: string };

let toolCache: { tools: UpstreamTool[]; at: number } | null = null;
const TOOL_TTL_MS = 10 * 60 * 1000;

/** Every installed skill in the workspace, with the name and one-line description the picker shows. */
export async function listTools(config: ChatConfig): Promise<UpstreamTool[]> {
  if (toolCache && Date.now() - toolCache.at < TOOL_TTL_MS) {
    return toolCache.tools;
  }
  const raw = await call<Array<{ id?: unknown; name?: unknown; meta?: { description?: unknown } | null }>>(config, "/api/v1/tools/");
  const tools = raw
    .filter((tool): tool is { id: string; name?: unknown; meta?: { description?: unknown } | null } => typeof tool.id === "string" && tool.id.length > 0)
    .map((tool) => ({
      id: tool.id,
      name: typeof tool.name === "string" && tool.name ? tool.name : tool.id,
      description: typeof tool.meta?.description === "string" ? tool.meta.description : "",
    }));
  toolCache = { tools, at: Date.now() };
  return tools;
}

/** Every installed skill. Without tool_ids the agent says its skills are switched off. */
export async function listToolIds(config: ChatConfig): Promise<string[]> {
  return (await listTools(config)).map((tool) => tool.id);
}

/**
 * Puts a visitor's file into the chat's workspace (its "artifacts"), as the Weather Skills web app
 * does for files dropped on its chat bar. Returns the path the agent sees.
 */
export async function uploadArtifact(config: ChatConfig, chatId: string, file: File): Promise<string> {
  const form = new FormData();
  form.append("path", file.name);
  form.append("file", file, file.name);
  const response = await fetch(`${config.baseUrl}/api/v1/chats/${chatId}/artifacts`, {
    method: "POST",
    cache: "no-store",
    headers: { Authorization: `Bearer ${config.apiKey}`, Accept: "application/json", ...orgHeader(config) },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    console.error(`[chat] upstream POST /artifacts -> ${response.status} ${detail}`);
    throw new UpstreamError(`Weather Skills answered ${response.status}`, response.status);
  }
  const result = (await response.json().catch(() => null)) as { path?: unknown } | null;
  return typeof result?.path === "string" && result.path ? result.path : file.name;
}

/** A visitor file already in the chat workspace, attached to one question. */
export type TurnFile = { path: string; name: string; size: number };

/** The chat-bar switches, as the Weather Skills web app sends them. */
export type TurnFeatures = { webSearch: boolean; fileReading: boolean };

export async function createChat(config: ChatConfig): Promise<UpstreamChat> {
  return call<UpstreamChat>(config, "/api/v1/chats/new", {
    method: "POST",
    body: JSON.stringify({
      chat: {
        id: "",
        title: "Cumulus visitor",
        models: [config.model],
        params: {},
        history: { messages: {}, currentId: null },
        messages: [],
        tags: [],
        timestamp: Date.now(),
      },
      ...(config.organizationId ? { organization_id: config.organizationId } : {}),
    }),
  });
}

export async function getChat(config: ChatConfig, chatId: string): Promise<UpstreamChat> {
  return call<UpstreamChat>(config, `/api/v1/chats/${chatId}`);
}

/**
 * A thumbs up (1) or down (-1) on one reply, sent as the Weather Skills web app sends it, so it
 * shows with the workspace's other ratings. Returns false when the message isn't in the chat.
 */
export async function sendFeedback(config: ChatConfig, chatId: string, messageId: string, rating: 1 | -1): Promise<boolean> {
  const chat = await getChat(config, chatId);
  const messages = chat.chat?.history?.messages ?? {};
  const message = messages[messageId];
  if (!message || message.role !== "assistant") return false;
  let index = 0;
  for (let id: string | null = messageId; id && messages[id]; id = messages[id].parentId) index += 1;
  const modelId = (message as { model?: string }).model ?? config.model;
  await call(config, "/api/v1/evaluations/feedback", {
    method: "POST",
    body: JSON.stringify({
      type: "rating",
      data: { rating, model_id: modelId },
      meta: { arena: false, model_id: modelId, message_id: messageId, message_index: index, chat_id: chatId },
      snapshot: { chat },
    }),
  });
  return true;
}

/** Starts one turn; the reply arrives on the socket session `sessionId`. Returns the task id. */
export async function startTurn(
  config: ChatConfig,
  options: {
    chatId: string;
    revision: number;
    parentId: string | null;
    content: string;
    sessionId: string;
    toolIds: string[];
    features: TurnFeatures;
    files: TurnFile[];
    generateTitle: boolean;
  },
): Promise<{ taskId: string | null; userId: string; assistantId: string }> {
  const userId = randomUUID();
  const assistantId = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const files = options.files.map((file) => ({ type: "file", name: file.name, size: file.size, sandboxPath: file.path }));
  const body = {
    stream: true,
    model: config.model,
    turn: {
      parent_id: options.parentId,
      expected_revision: options.revision,
      user_message: {
        id: userId,
        parentId: options.parentId,
        childrenIds: [assistantId],
        role: "user",
        content: options.content,
        timestamp: now,
        models: [config.model],
        ...(files.length ? { files } : {}),
      },
      assistant_message: {
        id: assistantId,
        parentId: userId,
        childrenIds: [],
        role: "assistant",
        content: "",
        done: false,
        model: config.model,
        modelName: "Weather Agent",
        modelIdx: 0,
        timestamp: now,
      },
    },
    ...(files.length ? { files } : {}),
    tool_ids: options.toolIds,
    // "File reading" on lets the agent read any file in the chat; off limits it to this question's attachments.
    features: {
      image_generation: false,
      code_interpreter: false,
      web_search: options.features.webSearch,
      read_artifacts: options.features.fileReading,
      read_artifact_paths: options.features.fileReading ? [] : options.files.map((file) => file.path),
    },
    session_id: options.sessionId,
    chat_id: options.chatId,
    id: assistantId,
    ...(options.generateTitle ? { background_tasks: { title_generation: true } } : {}),
  };
  const result = await call<{ status?: boolean; task_id?: string; error?: unknown }>(config, "/api/chat/completions", {
    method: "POST",
    body: JSON.stringify(body),
    timeoutMs: 30_000,
  });
  if (result?.error) {
    console.error("[chat] turn refused", JSON.stringify(result.error).slice(0, 300));
    throw new UpstreamError("Weather Skills refused the turn", 502);
  }
  return { taskId: result?.task_id ?? null, userId, assistantId };
}

/** Task ids still running for a chat. */
export async function listChatTasks(config: ChatConfig, chatId: string): Promise<string[]> {
  const result = await call<{ task_ids?: string[] }>(config, `/api/tasks/chat/${chatId}`).catch(() => null);
  return Array.isArray(result?.task_ids) ? result.task_ids : [];
}

export async function stopTask(config: ChatConfig, taskId: string): Promise<void> {
  await call(config, `/api/tasks/stop/${taskId}`, { method: "POST" });
}

/** A file from the chat's workspace (plots, CSVs). Streams the body; the caller checks type and size. */
export async function fetchArtifact(config: ChatConfig, chatId: string, path: string): Promise<Response> {
  return fetch(`${config.baseUrl}/api/v1/chats/${chatId}/artifacts/content?path=${encodeURIComponent(path)}`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${config.apiKey}`, ...orgHeader(config) },
    signal: AbortSignal.timeout(30_000),
  });
}
