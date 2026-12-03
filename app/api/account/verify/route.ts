import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { accountsReady } from "@/lib/member/api";
import { markVerified } from "@/lib/member/members";
import { signedIn } from "@/lib/member/routes";
import { redeemToken } from "@/lib/member/tokens";

const body = z.object({ token: z.string().min(1).max(100) });

/** Confirms the email from the sign-up link and signs the member in. */
export async function POST(request: Request) {
  if (!accountsReady()) {
    return jsonError(503, "Accounts are not available right now");
  }
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(400, "This link is not complete. Open it again from the email.");
  }
  try {
    const memberId = await redeemToken(parsed.data.token, "verify");
    const member = memberId === null ? null : await markVerified(memberId);
    if (!member) {
      return jsonError(410, "This link has expired or was already used. Sign in, or ask for a new link.");
    }
    return await signedIn(member);
  } catch (error) {
    console.error("[account verify]", error);
    return jsonError(500, "Could not confirm your email. Please try again.");
  }
}
