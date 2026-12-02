import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { chatIdFromIssuedToken } from "@/lib/chat/server/token";
import { weatherConfig } from "@/lib/weather-admin/account";
import { importChat, titleFromQuestion } from "@/lib/weather-admin/my-chats";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    chats: z
      .array(
        z
          .object({
            token: z.string().min(1).max(2000),
            title: z.string().max(200),
            updatedAt: z.number().int().positive(),
          })
          .strict(),
      )
      .max(30),
  })
  .strict();

/**
 * Brings the signed-in person's earlier chats, from this browser's history, into their list.
 * Each must come with the signed token Cumulus issued for it, so only chats really started here
 * can be added.
 */
export async function POST(request: Request) {
  return withUser(async (user) => {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return jsonError(400, "Bad request");
    try {
      const { tokenSecret } = weatherConfig();
      let added = 0;
      for (const chat of parsed.data.chats) {
        const chatId = await chatIdFromIssuedToken(chat.token, tokenSecret);
        if (!chatId) continue;
        const when = new Date(Math.min(chat.updatedAt, Date.now()));
        await importChat(user.id, chatId, titleFromQuestion(chat.title), when);
        added += 1;
      }
      return NextResponse.json({ added });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
