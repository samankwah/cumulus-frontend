import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { withMember } from "@/lib/member/api";
import { checkMemberPassword, deleteMember } from "@/lib/member/members";
import { signedOut } from "@/lib/member/routes";

const body = z.object({ password: z.string().max(200) });

/**
 * Deletes the signed-in member's account and Cumulus's list of their chats. The chats themselves
 * stay in the shared Weather Skills account, as anonymous visitors' chats do.
 */
export async function POST(request: Request) {
  return withMember(async (member) => {
    const parsed = body.safeParse(await readJson(request));
    if (!parsed.success || !(await checkMemberPassword(member.id, parsed.data.password))) {
      return jsonError(401, "Wrong password");
    }
    await deleteMember(member.id);
    return signedOut({ ok: true, deleted: true });
  });
}
