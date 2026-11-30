import { NextResponse } from "next/server";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { audit, weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";
import { taskInputSchema } from "@/lib/weather-admin/task-schema";
import { createTask, listTasks } from "@/lib/weather-admin/tasks";

export const dynamic = "force-dynamic";

/** The account's scheduled tasks and the team's shared ones. */
export async function GET() {
  return withUser(async () => {
    try {
      return NextResponse.json({ tasks: await listTasks(weatherConfig()) }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}

/** Creates a task (enabled). Admins only. */
export async function POST(request: Request) {
  return withUser(
    async (user) => {
      const parsed = taskInputSchema.safeParse(await readJson(request));
      if (!parsed.success) return jsonError(400, "Bad request");
      try {
        const task = await createTask(weatherConfig(), parsed.data);
        audit(user, "task.create", task.id);
        return NextResponse.json({ task }, { status: 201 });
      } catch (error) {
        return weatherFailure(error);
      }
    },
    { adminOnly: true },
  );
}
