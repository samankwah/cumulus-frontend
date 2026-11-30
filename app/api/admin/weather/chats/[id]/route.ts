import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { signChatToken, UUID_PATTERN } from "@/lib/chat/server/token";
import { audit, weatherConfig } from "@/lib/weather-admin/account";
import { changeAccountChat, deleteAccountChat, loadAccountChat } from "@/lib/weather-admin/chats";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), title: z.string().trim().min(1).max(200) }).strict(),
  z.object({ action: z.literal("pin") }).strict(),
  z.object({ action: z.literal("archive") }).strict(),
  z.object({ action: z.literal("visibility"), team: z.boolean() }).strict(),
  z.object({ action: z.literal("share") }).strict(),
]);

/**
 * Opens one of the account's chats in the panel: its messages plus a chat token, so asking,
 * editing, charts, ratings and stop go through the normal /api/chat routes.
 */
export async function GET(_request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad chat id");
  return withUser(async () => {
    try {
      const config = weatherConfig();
      const chat = await loadAccountChat(config, params.id);
      const token = await signChatToken(params.id, config.tokenSecret);
      return NextResponse.json({ ...chat, token }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}

/** Rename, pin, archive, share with the team / make private, or create a public share link. */
export async function POST(request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad chat id");
  return withUser(async (user) => {
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success) return jsonError(400, "Bad request");
    try {
      const result = await changeAccountChat(weatherConfig(), params.id, parsed.data);
      audit(user, `chat.${parsed.data.action}`, params.id);
      return NextResponse.json(result);
    } catch (error) {
      return weatherFailure(error);
    }
  });
}

/** Deletes the chat in Weather Skills (for everyone). Admins only. */
export async function DELETE(_request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad chat id");
  return withUser(
    async (user) => {
      try {
        await deleteAccountChat(weatherConfig(), params.id);
        audit(user, "chat.delete", params.id);
        return new NextResponse(null, { status: 204 });
      } catch (error) {
        return weatherFailure(error);
      }
    },
    { adminOnly: true },
  );
}
