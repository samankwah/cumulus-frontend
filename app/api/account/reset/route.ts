import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { accountsReady } from "@/lib/member/api";
import { MIN_PASSWORD_LENGTH, setMemberPassword } from "@/lib/member/members";
import { signedIn } from "@/lib/member/routes";
import { redeemToken } from "@/lib/member/tokens";

const body = z.object({ token: z.string().min(1).max(100), password: z.string().max(200) });

/** Sets a new password from the reset link, signs out every other browser and signs this one in. */
export async function POST(request: Request) {
  if (!accountsReady()) {
    return jsonError(503, "Accounts are not available right now");
  }
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(400, "This link is not complete. Open it again from the email.");
  }
  if (parsed.data.password.length < MIN_PASSWORD_LENGTH) {
    return jsonError(400, `Use at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  try {
    const memberId = await redeemToken(parsed.data.token, "reset");
    const member = memberId === null ? null : await setMemberPassword(memberId, parsed.data.password);
    if (!member) {
      return jsonError(410, "This link has expired or was already used. Ask for a new one.");
    }
    return await signedIn(member);
  } catch (error) {
    console.error("[account reset]", error);
    return jsonError(500, "Could not set the password. Please try again.");
  }
}
