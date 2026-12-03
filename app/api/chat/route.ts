import { z } from "zod";

import { buildUpstreamQuestion, chatContextSchema } from "@/lib/chat/context";
import { outOfScopePlace, outOfScopeReply } from "@/lib/chat/scope";
import { getChatConfig } from "@/lib/chat/server/config";
import { chatError, DISABLED_MESSAGE, isCrossSite } from "@/lib/chat/server/http";
import { beginRun, takeQuestion, visitorKey } from "@/lib/chat/server/rate-limit";
import { openSocketSession } from "@/lib/chat/server/socket";
import { sseResponse, watchReply } from "@/lib/chat/server/stream";
import { signChatToken, UUID_PATTERN, verifyChatToken } from "@/lib/chat/server/token";
import { createChat, getChat, listToolIds, startTurn, UpstreamError } from "@/lib/chat/server/upstream";
import { safeArtifactPath } from "@/lib/chat/parse-content";
import { CHAT_MAX_CHARS, CHAT_MAX_FILES } from "@/lib/chat/types";
import { hasSessionSecret } from "@/lib/auth/session";
import { currentUser } from "@/lib/auth/users";
import { hasDatabase } from "@/lib/db/client";
import { recordChat, titleFromQuestion } from "@/lib/weather-admin/my-chats";
import { currentMember } from "@/lib/member/members";
import { recordMemberChat, refundMemberQuestion, takeMemberQuestion } from "@/lib/member/my-chats";

/**
 * Ask the Weather Skills assistant. Streams the reply as Server-Sent Events.
 * Long skill runs can take minutes; past the budget the stream says "detached" and the browser
 * re-attaches with GET /api/chat/attach (the reply keeps running upstream).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

const BUDGET_MS = (maxDuration - 40) * 1000;

const bodySchema = z
  .object({
    token: z.string().max(2000).nullish(),
    message: z.string().trim().min(1).max(CHAT_MAX_CHARS),
    context: chatContextSchema.nullish(),
    /** Skills the visitor left switched on; missing means all of them. */
    toolIds: z.array(z.string().max(300)).max(500).nullish(),
    webSearch: z.boolean().optional(),
    fileReading: z.boolean().optional(),
    /** The question being edited: the new one replaces it (and everything after it). */
    editOf: z.string().regex(UUID_PATTERN).optional(),
    files: z
      .array(z.object({ path: z.string().max(200), name: z.string().max(200), size: z.number().int().nonnegative() }).strict())
      .max(CHAT_MAX_FILES)
      .optional(),
  })
  .strict();

export async function POST(request: Request) {
  const config = getChatConfig();
  if (!config) return chatError("disabled", DISABLED_MESSAGE, 503);
  if (isCrossSite(request)) return chatError("bad_request", "Cross-site request refused.", 403);

  let body: z.infer<typeof bodySchema>;
  try {
    body = bodySchema.parse(await request.json());
  } catch {
    return chatError("bad_request", `Please write a question of up to ${CHAT_MAX_CHARS} characters.`, 400);
  }

  // Attachments live in the visitor's own chat, so they need its token and plain relative paths.
  const files = (body.files ?? []).filter((file) => safeArtifactPath(file.path) === file.path);
  if (files.length !== (body.files ?? []).length || (files.length && !body.token)) {
    return chatError("bad_request", "One of the attached files can't be used. Remove it and attach it again.", 400);
  }

  let chatId: string | null = null;
  if (body.token) {
    chatId = await verifyChatToken(body.token, config.tokenSecret);
    if (!chatId) return chatError("expired", "This conversation has ended. Start a new one to keep going.", 401);
  }

  // Clearly about somewhere outside Ghana: answer at once, without the assistant or the visitor's
  // question allowance. The conversation (and its token) carries on untouched.
  const foreignPlace = outOfScopePlace(body.message);
  if (foreignPlace) {
    return sseResponse(async (send) => {
      send({ type: "local", text: outOfScopeReply(foreignPlace) });
    }, request.signal);
  }

  const limit = takeQuestion(visitorKey(request.headers));
  if (!limit.ok) {
    return limit.reason === "busy"
      ? chatError("busy", "The assistant is busy with other questions. Please try again in a minute.", 503, limit.retryAfter)
      : chatError("rate_limited", "You've asked a lot of questions in a short time.", 429, limit.retryAfter);
  }

  // A signed-in Cumulus admin's chats are kept under their name, so their sidebar lists only
  // their own. Public visitors have no session and nothing is recorded. Never blocks the answer.
  const accounts = hasDatabase() && hasSessionSecret();
  const askerId = accounts ? await currentUser().then((user) => user?.id ?? null, () => null) : null;
  // A signed-in public member: their chats follow them to any device, within a daily question cap.
  const memberId = accounts && askerId === null ? await currentMember().then((member) => member?.id ?? null, () => null) : null;
  if (memberId !== null && !(await takeMemberQuestion(memberId).catch(() => true))) {
    return chatError("rate_limited", "You've reached today's question limit for your account. It resets at midnight (UTC).", 429, secondsToUtcMidnight());
  }

  const startedAt = Date.now();
  return sseResponse(async (send, signal) => {
    const release = beginRun();
    let started = false;
    const session = await openSocketSession(config).catch((error: unknown) => {
      console.error("[chat] socket connect failed", error);
      return null;
    });
    try {
      if (!session) {
        send({ type: "error", code: "unavailable", message: "Couldn't reach the assistant. Please try again in a moment." });
        return;
      }

      const [allToolIds, chat] = await Promise.all([
        listToolIds(config),
        chatId ? getChat(config, chatId) : createChat(config),
      ]);
      const history = chat.chat?.history;
      let parentId = history?.currentId ?? null;
      const previous = parentId ? history?.messages[parentId] : undefined;
      if (previous?.role === "assistant" && !previous.done && !previous.error) {
        send({ type: "error", code: "busy", message: "Still working on your last question. Wait for it to finish or stop it first." });
        return;
      }
      // An edited question starts a new branch from where the original was asked.
      if (body.editOf) {
        const edited = chatId ? history?.messages[body.editOf] : undefined;
        if (edited?.role !== "user") {
          send({ type: "error", code: "bad_request", message: "That question can't be edited any more. Ask it again instead." });
          return;
        }
        parentId = edited.parentId ?? null;
      }

      // Only real skills; an empty choice is the visitor switching every skill off.
      const toolIds = body.toolIds ? allToolIds.filter((id) => body.toolIds!.includes(id)) : allToolIds;
      const firstTurn = !parentId;
      const turn = await startTurn(config, {
        chatId: chat.id,
        revision: chat.meta?.revision ?? 0,
        parentId,
        content: buildUpstreamQuestion(
          body.message,
          body.context ?? undefined,
          firstTurn,
          new Date(),
          files.map((file) => file.path),
        ),
        sessionId: session.sessionId,
        toolIds,
        features: { webSearch: body.webSearch ?? false, fileReading: body.fileReading ?? true },
        files,
        generateTitle: firstTurn,
      });

      started = true;
      if (memberId !== null) {
        void recordMemberChat(memberId, chat.id, titleFromQuestion(body.message)).catch((error: unknown) =>
          console.error("[chat] couldn't record the chat for its member", error),
        );
      }
      if (askerId !== null) {
        void recordChat(askerId, chat.id, titleFromQuestion(body.message)).catch((error: unknown) =>
          console.error("[chat] couldn't record the chat for its admin", error),
        );
      }

      const token = chatId && body.token ? body.token : await signChatToken(chat.id, config.tokenSecret);
      send({ type: "start", token, userId: turn.userId, assistantId: turn.assistantId });

      await watchReply({
        config,
        session,
        chatId: chat.id,
        assistantId: turn.assistantId,
        send,
        signal,
        deadline: startedAt + BUDGET_MS,
      });
    } catch (error) {
      if (error instanceof UpstreamError && error.status === 404) {
        send({ type: "error", code: "expired", message: "This conversation is no longer available. Start a new one to keep going." });
      } else if (error instanceof UpstreamError && error.status === 409) {
        send({ type: "error", code: "busy", message: "The conversation changed while sending. Please send your question again." });
      } else {
        console.error("[chat] ask failed", error);
        send({ type: "error", code: "unavailable", message: "Couldn't reach the assistant. Please try again in a moment." });
      }
    } finally {
      // A question that never reached the assistant doesn't count against the member's day.
      if (memberId !== null && !started) {
        void refundMemberQuestion(memberId).catch(() => undefined);
      }
      session?.close();
      release();
    }
  }, request.signal);
}

function secondsToUtcMidnight(now = Date.now()) {
  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);
  return Math.max(1, Math.ceil((midnight.getTime() - now) / 1000));
}
