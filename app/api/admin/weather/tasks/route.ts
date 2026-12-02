import { NextResponse } from "next/server";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { audit, weatherConfig } from "@/lib/weather-admin/account";
import { myTaskIds, recordTask } from "@/lib/weather-admin/my-chats";
import { weatherFailure } from "@/lib/weather-admin/route";
import { taskInputSchema } from "@/lib/weather-admin/task-schema";
import { createTask, listTasks } from "@/lib/weather-admin/tasks";

export const dynamic = "force-dynamic";

/** The scheduled tasks the signed-in person made here (not the whole organization's). */
export async function GET() {
  return withUser(async (user) => {
    try {
      const [tasks, mine] = await Promise.all([listTasks(weatherConfig()), myTaskIds(user.id)]);
      return NextResponse.json({ tasks: tasks.filter((task) => mine.has(task.id)) }, { headers: { "Cache-Control": "private, no-store" } });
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
        await recordTask(user.id, task.id);
        audit(user, "task.create", task.id);
        return NextResponse.json({ task }, { status: 201 });
      } catch (error) {
        return weatherFailure(error);
      }
    },
    { adminOnly: true },
  );
}
