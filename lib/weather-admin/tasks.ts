import type { ChatConfig } from "@/lib/chat/server/config";
import { call, listTools } from "@/lib/chat/server/upstream";

import { accountUser, WeatherAdminError } from "./account";

/**
 * Scheduled tasks ("automations") of the Weather Skills account, as chat.weather-skills.org shows
 * them. Times are cron in UTC (GMT, Ghana's time). Server only.
 */

export type TaskRunStatus = "running" | "success" | "failure" | "error" | "unknown";

export type TaskRun = {
  id: string;
  chatId: string | null;
  status: TaskRunStatus;
  summary: string | null;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  trigger: string;
  title: string | null;
};

export type Task = {
  id: string;
  name: string;
  prompt: string;
  cron: string;
  enabled: boolean;
  pinned: boolean;
  team: boolean;
  mine: boolean;
  /** null: every installed skill. */
  toolIds: string[] | null;
  webSearch: boolean;
  fileReading: boolean;
  /** Lets the agent send email. On unless switched off, as upstream. */
  email: boolean;
  timeoutMinutes: number | null;
  runnerType: string;
  lastRun: TaskRun | null;
  seenRunId: string | null;
  updatedAt: number;
};

type RawRun = {
  id: string;
  chat_id?: string | null;
  status?: string;
  summary?: string | null;
  error?: unknown;
  started_at?: number | null;
  finished_at?: number | null;
  triggered_by?: string;
  chat_title?: string | null;
};

type RawTask = {
  id: string;
  name?: string;
  prompt?: string;
  cron?: string | null;
  enabled?: boolean;
  pinned?: boolean;
  visibility?: string;
  user_id?: string;
  tool_ids?: string[] | null;
  features?: Record<string, unknown> | null;
  timeout_minutes?: number | null;
  runner_type?: string | null;
  last_run?: RawRun | null;
  seen_run_id?: string | null;
  updated_at?: number;
};

const STATUSES: TaskRunStatus[] = ["running", "success", "failure", "error", "unknown"];

function toRun(raw: RawRun): TaskRun {
  const status = STATUSES.includes(raw.status as TaskRunStatus) ? (raw.status as TaskRunStatus) : "unknown";
  return {
    id: raw.id,
    chatId: raw.chat_id ?? null,
    status,
    summary: typeof raw.summary === "string" ? raw.summary : null,
    error: typeof raw.error === "string" ? raw.error.slice(0, 500) : raw.error ? "The run failed." : null,
    startedAt: raw.started_at ?? null,
    finishedAt: raw.finished_at ?? null,
    // "schedule", or the id of whoever pressed Run now.
    trigger: raw.triggered_by === "schedule" ? "schedule" : raw.triggered_by ? "manual" : "",
    title: raw.chat_title ?? null,
  };
}

function toTask(raw: RawTask, me: string): Task {
  const features = raw.features ?? {};
  return {
    id: raw.id,
    name: raw.name ?? "Untitled task",
    prompt: raw.prompt ?? "",
    cron: raw.cron ?? "",
    enabled: raw.enabled !== false,
    pinned: !!raw.pinned,
    team: raw.visibility === "organization",
    mine: raw.user_id === me,
    toolIds: Array.isArray(raw.tool_ids) ? raw.tool_ids : null,
    webSearch: features.web_search === true,
    fileReading: features.read_artifacts === true,
    email: features.email !== false,
    timeoutMinutes: typeof raw.timeout_minutes === "number" ? raw.timeout_minutes : null,
    runnerType: raw.runner_type ?? "",
    lastRun: raw.last_run ? toRun(raw.last_run) : null,
    seenRunId: raw.seen_run_id ?? null,
    updatedAt: raw.updated_at ?? 0,
  };
}

export async function listTasks(config: ChatConfig): Promise<Task[]> {
  const [user, raw] = await Promise.all([accountUser(config), call<RawTask[]>(config, "/api/v1/automations/")]);
  return (Array.isArray(raw) ? raw : []).map((task) => toTask(task, user.id));
}

async function rawTask(config: ChatConfig, id: string): Promise<RawTask> {
  return call<RawTask>(config, `/api/v1/automations/${id}`);
}

export async function loadTask(config: ChatConfig, id: string): Promise<{ task: Task; runs: TaskRun[] }> {
  // One task alone comes without the viewer's pin, last run and "seen" mark; the list has them.
  const [user, raw, runs, all] = await Promise.all([
    accountUser(config),
    rawTask(config, id),
    call<RawRun[]>(config, `/api/v1/automations/${id}/runs`).catch(() => []),
    call<RawTask[]>(config, "/api/v1/automations/").catch(() => []),
  ]);
  const listed = (Array.isArray(all) ? all : []).find((task) => task.id === id);
  const merged: RawTask = { ...raw, pinned: listed?.pinned, last_run: listed?.last_run, seen_run_id: listed?.seen_run_id };
  return { task: toTask(merged, user.id), runs: (Array.isArray(runs) ? runs : []).slice(0, 30).map(toRun) };
}

/** Plain English ("every weekday at 7am") or cron to cron; null when not understood. */
export async function parseSchedule(config: ChatConfig, text: string): Promise<string | null> {
  const result = await call<unknown>(config, "/api/v1/automations/schedule", {
    method: "POST",
    body: JSON.stringify({ schedule: text }),
  });
  return typeof result === "string" && result.trim() ? result.trim() : null;
}

export type RunnerSize = { type: string; name: string; description: string; needsApproval: boolean };

export async function taskOptions(config: ChatConfig): Promise<{ sizes: RunnerSize[]; tools: { id: string; name: string }[] }> {
  const query = config.organizationId ? `?organization_id=${encodeURIComponent(config.organizationId)}` : "";
  const [sizes, tools] = await Promise.all([
    call<{ sizes?: Array<{ type: string; display_name?: string; description?: string; requires_approval?: boolean }> }>(
      config,
      `/api/v1/automations/runner-sizes${query}`,
    ).catch(() => ({ sizes: [] })),
    listTools(config).catch(() => []),
  ]);
  return {
    sizes: (sizes.sizes ?? []).map((size) => ({
      type: size.type,
      name: size.display_name ?? size.type,
      description: size.description ?? "",
      needsApproval: !!size.requires_approval,
    })),
    tools: tools.map((tool) => ({ id: tool.id, name: tool.name })),
  };
}

export type TaskInput = {
  name: string;
  prompt: string;
  schedule: string;
  team: boolean;
  toolIds: string[] | null;
  webSearch: boolean;
  fileReading: boolean;
  email: boolean;
  timeoutMinutes: number | null;
  runnerType: string;
};

async function body(config: ChatConfig, input: TaskInput, features: Record<string, unknown>) {
  const schedule = input.schedule.trim();
  const cron = schedule ? await parseSchedule(config, schedule) : "";
  if (cron === null) throw new WeatherAdminError("That schedule wasn't understood. Try “every weekday at 7am”.", 400);
  return {
    name: input.name,
    prompt: input.prompt,
    cron,
    visibility: input.team ? "organization" : "private",
    tool_ids: input.toolIds,
    // Keep switches this form doesn't show (code interpreter, preferences…) as they were.
    features: { ...features, web_search: input.webSearch, read_artifacts: input.fileReading, email: input.email },
    timeout_minutes: input.timeoutMinutes,
    runner_type: input.runnerType,
  };
}

async function ownTask(config: ChatConfig, id: string): Promise<RawTask> {
  const [user, raw] = await Promise.all([accountUser(config), rawTask(config, id)]);
  if (raw.user_id !== user.id) throw new WeatherAdminError("Only the person who made this task can change it.", 403);
  return raw;
}

export async function createTask(config: ChatConfig, input: TaskInput): Promise<Task> {
  const user = await accountUser(config);
  const raw = await call<RawTask>(config, "/api/v1/automations/", {
    method: "POST",
    body: JSON.stringify({ ...(await body(config, input, {})), model: config.model, enabled: true, source_chat_id: null }),
  });
  return toTask(raw, user.id);
}

export async function updateTask(config: ChatConfig, id: string, input: TaskInput): Promise<Task> {
  const existing = await ownTask(config, id);
  const user = await accountUser(config);
  const raw = await call<RawTask>(config, `/api/v1/automations/${id}/update`, {
    method: "POST",
    body: JSON.stringify(await body(config, input, existing.features ?? {})),
  });
  return toTask(raw, user.id);
}

export async function setTaskEnabled(config: ChatConfig, id: string, enabled: boolean): Promise<void> {
  await ownTask(config, id);
  await call(config, `/api/v1/automations/${id}/update`, { method: "POST", body: JSON.stringify({ enabled }) });
}

export async function setTaskPinned(config: ChatConfig, id: string, pinned: boolean): Promise<void> {
  await call(config, `/api/v1/automations/${id}/pin`, { method: "POST", body: JSON.stringify({ pinned }) });
}

export async function markTaskSeen(config: ChatConfig, id: string, runId: string): Promise<void> {
  await call(config, `/api/v1/automations/${id}/seen`, { method: "POST", body: JSON.stringify({ run_id: runId }) });
}

/** Starts a run now; returns the chat it writes to. */
export async function runTask(config: ChatConfig, id: string): Promise<{ chatId: string | null }> {
  await ownTask(config, id);
  const run = await call<RawRun>(config, `/api/v1/automations/${id}/run`, { method: "POST" });
  return { chatId: run?.chat_id ?? null };
}

export async function deleteTask(config: ChatConfig, id: string): Promise<void> {
  await ownTask(config, id);
  await call(config, `/api/v1/automations/${id}`, { method: "DELETE" });
}
