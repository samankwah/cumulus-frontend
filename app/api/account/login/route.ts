import { z } from "zod";

import { jsonError, readJson } from "@/lib/auth/api";
import { accountsReady } from "@/lib/member/api";
import { checkMemberLogin } from "@/lib/member/members";
import { signedIn } from "@/lib/member/routes";

const body = z.object({ email: z.string().max(200), password: z.string().max(200) });

export async function POST(request: Request) {
  if (!accountsReady()) {
    return jsonError(503, "Accounts are not available right now");
  }
  const parsed = body.safeParse(await readJson(request));
  if (!parsed.success || !parsed.data.email.trim() || !parsed.data.password) {
    return jsonError(400, "Enter your email and password");
  }
  try {
    const result = await checkMemberLogin(parsed.data.email, parsed.data.password);
    if (result.ok) {
      return await signedIn(result.member);
    }
    if (result.reason === "locked") {
      return jsonError(429, `Too many failed attempts. Try again in ${result.minutes} minute${result.minutes === 1 ? "" : "s"}.`);
    }
    if (result.reason === "unverified") {
      return jsonError(403, "Confirm your email first: open the link we sent you.", { code: "unverified" });
    }
    return jsonError(401, "Wrong email or password");
  } catch (error) {
    console.error("[account login]", error);
    return jsonError(500, "Could not sign in. Please try again.");
  }
}
