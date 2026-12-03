import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { signChatToken, UUID_PATTERN } from "@/lib/chat/server/token";
import { withMember } from "@/lib/member/api";
import { changeMemberChat, forgetMemberChat, ownsMemberChat } from "@/lib/member/my-chats";
import { weatherConfig } from "@/lib/weather-admin/account";
import { changeAccountChat, loadAccountChat } from "@/lib/weather-admin/chats";
import { weatherFailure } from "@/lib/weather-admin/route";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

const NOT_YOURS = "That chat isn't in your list.";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("rename"), title: z.string().trim().min(1).max(200) }).strict(),
  z.object({ action: z.literal("pin"), pinned: z.boolean() }).strict(),
  z.object({ action: z.literal("remove") }).strict(),
]);

/** Opens one of the member's chats: its messages plus a chat token, so asking carries on as normal. */
export async function GET(_request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad chat id");
  return withMember(async (member) => {
    try {
      if (!(await ownsMemberChat(member.id, params.id))) return jsonError(404, NOT_YOURS);
      const config = weatherConfig();
      const { title, messages } = await loadAccountChat(config, params.id);
      const token = await signChatToken(params.id, config.tokenSecret);
      return NextResponse.json({ title, messages, token }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}

/**
 * Rename, pin or remove from the member's list. Pins live in Cumulus only; "remove" takes the chat
 * off the member's list without deleting it in Weather Skills.
 */
export async function POST(request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad chat id");
  return withMember(async (member) => {
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success) return jsonError(400, "Bad request");
    try {
      if (!(await ownsMemberChat(member.id, params.id))) return jsonError(404, NOT_YOURS);
      const change = parsed.data;
      if (change.action === "rename") {
        await changeAccountChat(weatherConfig(), params.id, { action: "rename", title: change.title });
        await changeMemberChat(member.id, params.id, { title: change.title });
      } else if (change.action === "pin") {
        await changeMemberChat(member.id, params.id, { pinned: change.pinned });
      } else {
        await forgetMemberChat(member.id, params.id);
      }
      return NextResponse.json({ ok: true });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}
