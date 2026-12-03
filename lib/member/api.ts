import { jsonError } from "@/lib/auth/api";
import { hasSessionSecret } from "@/lib/auth/session";
import { hasDatabase } from "@/lib/db/client";
import { currentMember } from "@/lib/member/members";
import type { Member } from "@/lib/member/members";

export function accountsReady() {
  return hasDatabase() && hasSessionSecret();
}

/** Runs a handler for the signed-in member, with consistent errors (counterpart of withUser). */
export async function withMember(handler: (member: Member) => Promise<Response>): Promise<Response> {
  if (!accountsReady()) {
    return jsonError(503, "Accounts are not available right now");
  }
  try {
    const member = await currentMember();
    if (!member) {
      return jsonError(401, "Please sign in");
    }
    return await handler(member);
  } catch (error) {
    console.error("[account api]", error);
    return jsonError(500, "Something went wrong. Please try again.");
  }
}
