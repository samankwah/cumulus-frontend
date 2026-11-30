import { NextResponse } from "next/server";

import { cleanFileName } from "@/lib/chat/files";
import { getChatConfig } from "@/lib/chat/server/config";
import { chatError, DISABLED_MESSAGE, isCrossSite } from "@/lib/chat/server/http";
import { takeUpload, visitorKey } from "@/lib/chat/server/rate-limit";
import { signChatToken, verifyChatToken } from "@/lib/chat/server/token";
import { createChat, uploadArtifact, UpstreamError } from "@/lib/chat/server/upstream";
import { CHAT_FILE_EXTENSIONS, CHAT_MAX_FILE_BYTES } from "@/lib/chat/types";

/**
 * Attach a file to the visitor's conversation: it is copied into the chat's workspace, where the
 * agent can read it. With no conversation yet, one is started and its token returned.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const config = getChatConfig();
  if (!config) return chatError("disabled", DISABLED_MESSAGE, 503);
  if (isCrossSite(request)) return chatError("bad_request", "Cross-site request refused.", 403);

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > CHAT_MAX_FILE_BYTES + 64 * 1024) return chatError("bad_request", "That file is too big (4 MB at most).", 413);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return chatError("bad_request", "Couldn't read that file.", 400);
  }
  const file = form.get("file");
  const tokenValue = form.get("token");
  if (!(file instanceof File) || file.size === 0) return chatError("bad_request", "That file is empty.", 400);
  if (file.size > CHAT_MAX_FILE_BYTES) return chatError("bad_request", "That file is too big (4 MB at most).", 413);
  const name = cleanFileName(file.name);
  const extension = name?.toLowerCase().match(/\.[a-z0-9]+$/)?.[0];
  if (!name || !extension || !CHAT_FILE_EXTENSIONS.includes(extension)) {
    return chatError("bad_request", "That type of file can't be attached. Try CSV, Excel, PDF, text, JSON, NetCDF or an image.", 415);
  }

  let chatId: string | null = null;
  if (typeof tokenValue === "string" && tokenValue) {
    chatId = await verifyChatToken(tokenValue, config.tokenSecret);
    if (!chatId) return chatError("expired", "This conversation has ended. Start a new one to keep going.", 401);
  }

  const limit = takeUpload(visitorKey(request.headers));
  if (!limit.ok) return chatError("rate_limited", "You've attached a lot of files today.", 429, limit.retryAfter);

  try {
    const token = chatId && typeof tokenValue === "string" ? tokenValue : null;
    const id = chatId ?? (await createChat(config)).id;
    const path = await uploadArtifact(config, id, new File([file], name, { type: file.type || "application/octet-stream" }));
    return NextResponse.json(
      { token: token ?? (await signChatToken(id, config.tokenSecret)), file: { path, name, size: file.size } },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 404) {
      return chatError("expired", "This conversation is no longer available. Start a new one to keep going.", 401);
    }
    console.error("[chat] upload failed", error);
    return chatError("unavailable", "Couldn't attach that file. Please try again.", 502);
  }
}
