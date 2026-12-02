import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { signChatToken, UUID_PATTERN } from "@/lib/chat/server/token";
import { audit, weatherConfig } from "@/lib/weather-admin/account";
import { changeAccountChat, deleteAccountChat, loadAccountChat } from "@/lib/weather-admin/chats";
import { forgetMyChat, ownsChat, ownsTask, renameMyChat } from "@/lib/weather-admin/my-chats";
import { loadTask } from "@/lib/weather-admin/tasks";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

// Only chats the person started in the panel are theirs to open or change here.
const NOT_YOURS = "That chat isn't in your list.";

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
export async function GET(request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad chat id");
  const task = new URL(request.url).searchParams.get("task");
  if (task && !UUID_PATTERN.test(task)) return jsonError(400, "Bad task id");
  return withUser(async (user) => {
    try {
      const config = weatherConfig();
      // Yours, or a run of the scheduled task it was opened from.
      const allowed =
        (await ownsChat(user.id, params.id)) ||
        (task && (await ownsTask(user.id, task)) ? (await loadTask(config, task)).runs.some((run) => run.chatId === params.id) : false);
      if (!allowed) return jsonError(404, NOT_YOURS);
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
      if (!(await ownsChat(user.id, params.id))) return jsonError(404, NOT_YOURS);
      const result = await changeAccountChat(weatherConfig(), params.id, parsed.data);
      if (parsed.data.action === "rename") await renameMyChat(user.id, params.id, parsed.data.title);
      // An archived chat leaves the list, as on chat.weather-skills.org.
      if (parsed.data.action === "archive") await forgetMyChat(user.id, params.id);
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
        if (!(await ownsChat(user.id, params.id))) return jsonError(404, NOT_YOURS);
        await deleteAccountChat(weatherConfig(), params.id);
        await forgetMyChat(user.id, params.id);
        audit(user, "chat.delete", params.id);
        return new NextResponse(null, { status: 204 });
      } catch (error) {
        return weatherFailure(error);
      }
    },
    { adminOnly: true },
  );
}
