import { NextResponse } from "next/server";
import { z } from "zod";

import { jsonError, readJson, withUser } from "@/lib/auth/api";
import { UUID_PATTERN } from "@/lib/chat/server/token";
import { audit, weatherConfig } from "@/lib/weather-admin/account";
import { weatherFailure } from "@/lib/weather-admin/route";
import { forgetTask, ownsTask } from "@/lib/weather-admin/my-chats";
import { taskInputSchema } from "@/lib/weather-admin/task-schema";
import {
  deleteTask,
  loadTask,
  markTaskSeen,
  runTask,
  setTaskEnabled,
  setTaskPinned,
  updateTask,
} from "@/lib/weather-admin/tasks";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

// Only tasks the person made here are theirs to see or change.
const NOT_YOURS = "That task isn't in your list.";

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update"), task: taskInputSchema }).strict(),
  z.object({ action: z.literal("enabled"), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("pin"), pinned: z.boolean() }).strict(),
  z.object({ action: z.literal("seen"), runId: z.string().regex(UUID_PATTERN) }).strict(),
  z.object({ action: z.literal("run") }).strict(),
]);

/** One task with its recent runs. */
export async function GET(_request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad task id");
  return withUser(async (user) => {
    try {
      if (!(await ownsTask(user.id, params.id))) return jsonError(404, NOT_YOURS);
      return NextResponse.json(await loadTask(weatherConfig(), params.id), { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      return weatherFailure(error);
    }
  });
}

/**
 * Editors can run, pause/resume, pin and mark a run seen; changing what the task does is for
 * admins. Only the account's own tasks can be changed or run (checked in lib/weather-admin/tasks).
 */
export async function POST(request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad task id");
  return withUser(async (user) => {
    const parsed = actionSchema.safeParse(await readJson(request));
    if (!parsed.success) return jsonError(400, "Bad request");
    const change = parsed.data;
    if (change.action === "update" && user.role !== "admin") return jsonError(403, "Only admins can change a task.");
    try {
      if (!(await ownsTask(user.id, params.id))) return jsonError(404, NOT_YOURS);
      const config = weatherConfig();
      let result: object = {};
      if (change.action === "update") result = { task: await updateTask(config, params.id, change.task) };
      else if (change.action === "enabled") await setTaskEnabled(config, params.id, change.enabled);
      else if (change.action === "pin") await setTaskPinned(config, params.id, change.pinned);
      else if (change.action === "seen") await markTaskSeen(config, params.id, change.runId);
      else result = await runTask(config, params.id);
      if (change.action !== "seen") audit(user, `task.${change.action}`, params.id);
      return NextResponse.json(result);
    } catch (error) {
      return weatherFailure(error);
    }
  });
}

/** Deletes the task and stops its schedule. Admins only. */
export async function DELETE(_request: Request, { params }: Params) {
  if (!UUID_PATTERN.test(params.id)) return jsonError(400, "Bad task id");
  return withUser(
    async (user) => {
      try {
        if (!(await ownsTask(user.id, params.id))) return jsonError(404, NOT_YOURS);
        await deleteTask(weatherConfig(), params.id);
        await forgetTask(user.id, params.id);
        audit(user, "task.delete", params.id);
        return new NextResponse(null, { status: 204 });
      } catch (error) {
        return weatherFailure(error);
      }
    },
    { adminOnly: true },
  );
}
