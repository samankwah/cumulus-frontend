"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Scheduled tasks of the Weather Skills account, as /api/admin/weather/tasks returns them. */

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
  toolIds: string[] | null;
  webSearch: boolean;
  fileReading: boolean;
  email: boolean;
  timeoutMinutes: number | null;
  runnerType: string;
  lastRun: TaskRun | null;
  seenRunId: string | null;
  updatedAt: number;
};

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

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function taskRequest<T = object>(path: string, init: RequestInit = {}): Promise<Result<T>> {
  try {
    const response = await fetch(`/api/admin/weather/tasks${path}`, {
      cache: "no-store",
      ...init,
      headers: init.body ? { "Content-Type": "application/json" } : undefined,
    });
    if (response.status === 204) return { ok: true } as Result<T>;
    const data = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) return { ok: false, error: data.error ?? "That didn't work. Please try again." };
    return { ok: true, ...data };
  } catch {
    return { ok: false, error: "You seem to be offline." };
  }
}

const WEEK = 7 * 24 * 60 * 60;

/** The dot beside a task: a run going now, or a finished run nobody has looked at yet. */
export function taskDot(task: Task, now = Date.now() / 1000): TaskRunStatus | null {
  const run = task.lastRun;
  if (!run) return null;
  if (run.status === "running") return "running";
  if (run.id === task.seenRunId) return null;
  if (now - (run.finishedAt ?? run.startedAt ?? 0) > WEEK) return null;
  return run.status;
}

/** Keeps the task list fresh while the wide panel is open: every 15 s while a run is going, else 60 s. */
export function useWeatherTasks(active: boolean) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    const result = await taskRequest<{ tasks: Task[] }>("");
    if (result.ok) {
      setTasks(result.tasks);
      setError(null);
    } else setError(result.error);
  }, []);

  const running = !!tasks?.some((task) => task.lastRun?.status === "running");
  useEffect(() => {
    if (!active) return;
    void refresh();
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    timer.current = window.setInterval(tick, running ? 15_000 : 60_000);
    return () => {
      if (timer.current) window.clearInterval(timer.current);
    };
  }, [active, refresh, running]);

  const patch = useCallback((id: string, change: Partial<Task>) => {
    setTasks((list) => list?.map((task) => (task.id === id ? { ...task, ...change } : task)) ?? list);
  }, []);

  const replace = useCallback((task: Task) => {
    setTasks((list) => (list ? (list.some((item) => item.id === task.id) ? list.map((item) => (item.id === task.id ? task : item)) : [task, ...list]) : [task]));
  }, []);

  const drop = useCallback((id: string) => setTasks((list) => list?.filter((task) => task.id !== id) ?? list), []);

  const setPinned = useCallback(
    async (task: Task, pinned: boolean) => {
      patch(task.id, { pinned });
      const result = await taskRequest(`/${task.id}`, { method: "POST", body: JSON.stringify({ action: "pin", pinned }) });
      if (!result.ok) patch(task.id, { pinned: !pinned });
      return result;
    },
    [patch],
  );

  const setEnabled = useCallback(
    async (task: Task, enabled: boolean) => {
      patch(task.id, { enabled });
      const result = await taskRequest(`/${task.id}`, { method: "POST", body: JSON.stringify({ action: "enabled", enabled }) });
      if (!result.ok) patch(task.id, { enabled: !enabled });
      return result;
    },
    [patch],
  );

  const markSeen = useCallback(
    (task: Task) => {
      const run = task.lastRun;
      if (!run || run.status === "running" || run.id === task.seenRunId) return;
      patch(task.id, { seenRunId: run.id });
      void taskRequest(`/${task.id}`, { method: "POST", body: JSON.stringify({ action: "seen", runId: run.id }) });
    },
    [patch],
  );

  return { tasks, error, refresh, patch, replace, drop, setPinned, setEnabled, markSeen };
}

export type WeatherTasks = ReturnType<typeof useWeatherTasks>;
