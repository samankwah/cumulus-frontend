import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { chatIdFromIssuedToken } from "@/lib/chat/server/token";
import { withMember } from "@/lib/member/api";
import { importMemberChat } from "@/lib/member/my-chats";
import { weatherConfig } from "@/lib/weather-admin/account";
import { titleFromQuestion } from "@/lib/weather-admin/my-chats";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    chats: z
      .array(z.object({ token: z.string().min(1).max(2000), title: z.string().max(200), updatedAt: z.number().int().positive() }).strict())
      .max(30),
  })
  .strict();

/**
 * Brings the chats a member started in this browser before signing in into their account. Each
 * needs the signed token Cumulus issued for it, so only chats really started here can be added.
 */
export async function POST(request: Request) {
  return withMember(async (member) => {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) return jsonError(400, "Bad request");
    try {
      const { tokenSecret } = weatherConfig();
      let added = 0;
      for (const chat of parsed.data.chats) {
        const chatId = await chatIdFromIssuedToken(chat.token, tokenSecret);
        if (!chatId) continue;
        await importMemberChat(member.id, chatId, titleFromQuestion(chat.title), new Date(Math.min(chat.updatedAt, Date.now())));
        added += 1;
      }
      return NextResponse.json({ added });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
