import { NextResponse } from "next/server";

import { getChatConfig } from "@/lib/chat/server/config";
import { chatError, DISABLED_MESSAGE } from "@/lib/chat/server/http";
import { listTools } from "@/lib/chat/server/upstream";

/** The skills the visitor can switch on or off in the composer (names and descriptions only). */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const config = getChatConfig();
  if (!config) return chatError("disabled", DISABLED_MESSAGE, 503);
  try {
    const tools = await listTools(config);
    return NextResponse.json(
      { tools: tools.map(({ id, name, description }) => ({ id, name, description: description.slice(0, 240) })) },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (error) {
    console.error("[chat] tools failed", error);
    return chatError("unavailable", "Couldn't load the skills list.", 502);
  }
}
