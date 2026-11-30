import { NextResponse } from "next/server";
import { z } from "zod";

import { getChatConfig } from "@/lib/chat/server/config";
import { chatError, DISABLED_MESSAGE, isCrossSite } from "@/lib/chat/server/http";
import { takeRating, visitorKey } from "@/lib/chat/server/rate-limit";
import { UUID_PATTERN, verifyChatToken } from "@/lib/chat/server/token";
import { sendFeedback } from "@/lib/chat/server/upstream";

/** A visitor's thumbs up or down on one reply, passed on to the Weather Skills ratings. */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    token: z.string().max(2000),
    message: z.string().regex(UUID_PATTERN),
    rating: z.union([z.literal(1), z.literal(-1)]),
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
    return chatError("bad_request", "Bad request.", 400);
  }
  const chatId = await verifyChatToken(body.token, config.tokenSecret);
  if (!chatId) return chatError("expired", "This conversation has ended.", 401);
  if (!takeRating(visitorKey(request.headers))) return chatError("rate_limited", "Too many ratings. Try again later.", 429);

  try {
    const found = await sendFeedback(config, chatId, body.message, body.rating);
    if (!found) return chatError("bad_request", "That reply isn't in this conversation.", 404);
  } catch {
    return chatError("upstream", "The rating couldn't be sent.", 502);
  }
  return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
