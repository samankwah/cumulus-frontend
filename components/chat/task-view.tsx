"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { describeCron } from "@/lib/chat/cron-text";

import { ClockIcon, LockIcon, PlusIcon, PushPinIcon, TrashIcon, UsersIcon } from "./icons";
import type { WeatherAdmin } from "./sidebar-account";
import { taskDot, taskRequest, type Task, type TaskInput, type TaskRun, type WeatherTasks } from "./use-weather-tasks";

/**
 * Scheduled tasks in the panel's main column, like chat.weather-skills.org: the list, one task
 * with its runs, and the form to make or change one.
 */

export type TaskViewState = { kind: "list" } | { kind: "task"; id: string } | { kind: "new" };

type Options = { sizes: { type: string; name: string; description: string; needsApproval: boolean }[]; tools: { id: string; name: string }[] };

const when = (seconds: number | null) =>
  seconds
    ? new Date(seconds * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "";

const STATUS_TEXT: Record<TaskRun["status"], string> = {
  running: "Running",
  success: "Done",
  failure: "Failed",
  error: "Error",
  unknown: "Finished",
};

export function StatusDot({ status }: { status: TaskRun["status"] | null }) {
  if (!status) return null;
  return <span className={`ask-task-dot is-${status}`} role="img" aria-label={STATUS_TEXT[status]} title={STATUS_TEXT[status]} />;
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`ask-switch${on ? " is-on" : ""}`}
      onClick={() => onChange(!on)}
      disabled={disabled}
    >
      <span />
    </button>
  );
}

function useOptions(): Options | null {
  const [options, setOptions] = useState<Options | null>(null);
  useEffect(() => {
    void taskRequest<Options>("/options").then((result) => {
      if (result.ok) setOptions({ sizes: result.sizes, tools: result.tools });
    });
  }, []);
  return options;
}

const blank: TaskInput = {
  name: "",
  prompt: "",
  schedule: "",
  team: false,
  toolIds: null,
  webSearch: false,
  fileReading: false,
  // Off unless chosen here, so a test task can't email anyone by surprise.
  email: false,
  timeoutMinutes: null,
  runnerType: "",
};

const fromTask = (task: Task): TaskInput => ({
  name: task.name,
  prompt: task.prompt,
  schedule: task.cron,
  team: task.team,
  toolIds: task.toolIds,
  webSearch: task.webSearch,
  fileReading: task.fileReading,
  email: task.email,
  timeoutMinutes: task.timeoutMinutes,
  runnerType: task.runnerType,
});

/** Plain-English schedule box with a live reading of what it means. */
function ScheduleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [reading, setReading] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    const text = value.trim();
    if (!text) {
      setReading({ text: "No schedule: it runs only when started.", ok: true });
      return;
    }
    setReading(null);
    let live = true;
    const id = window.setTimeout(async () => {
      const result = await taskRequest<{ cron: string | null }>("/schedule", { method: "POST", body: JSON.stringify({ schedule: text }) });
      if (!live) return;
      if (!result.ok) setReading({ text: result.error, ok: false });
      else if (!result.cron) setReading({ text: "Not understood. Try “every weekday at 7am”, “mondays and thursdays at 6pm”, or cron.", ok: false });
      else setReading({ text: describeCron(result.cron), ok: true });
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [value]);
  return (
    <label className="ask-task-field">
      <span>Schedule</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder="every weekday at 7am, or 0 7 * * 1-5" maxLength={200} />
      <small className={reading && !reading.ok ? "is-bad" : ""} aria-live="polite">
        {reading ? reading.text : "Reading…"}
      </small>
    </label>
  );
}

function TaskForm({
  initial,
  options,
  saving,
  error,
  onSave,
  onCancel,
  submitLabel,
}: {
  initial: TaskInput;
  options: Options | null;
  saving: boolean;
  error: string | null;
  onSave: (input: TaskInput) => void;
  onCancel: () => void;
  submitLabel: string;
}) {
  const [form, setForm] = useState<TaskInput>(initial);
  const set = <K extends keyof TaskInput>(key: K, value: TaskInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const ready = form.name.trim() && form.prompt.trim();

  return (
    <form
      className="ask-task-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !saving) onSave(form);
      }}
    >
      <label className="ask-task-field">
        <span>Name</span>
        <input value={form.name} onChange={(event) => set("name", event.target.value)} maxLength={200} required />
      </label>
      <label className="ask-task-field">
        <span>Prompt</span>
        <textarea
          value={form.prompt}
          onChange={(event) => set("prompt", event.target.value)}
          rows={6}
          maxLength={20000}
          placeholder="What the agent should do on each run"
          required
        />
      </label>
      <ScheduleField value={form.schedule} onChange={(value) => set("schedule", value)} />

      <div className="ask-task-switches">
        <div className="ask-task-switch">
          <Switch on={form.team} onChange={(value) => set("team", value)} label="Share with team" />
          <span>
            <strong>Share with team</strong>
            <small>Everyone in the organization can see it and its runs.</small>
          </span>
        </div>
        <div className="ask-task-switch">
          <Switch on={form.webSearch} onChange={(value) => set("webSearch", value)} label="Web search" />
          <span>
            <strong>Web search</strong>
            <small>Let the agent search the web.</small>
          </span>
        </div>
        <div className="ask-task-switch">
          <Switch on={form.fileReading} onChange={(value) => set("fileReading", value)} label="File reading" />
          <span>
            <strong>File reading</strong>
            <small>Let the agent read files in the run&apos;s chat.</small>
          </span>
        </div>
        <div className={`ask-task-switch${form.email ? " is-warn" : ""}`}>
          <Switch on={form.email} onChange={(value) => set("email", value)} label="Send email" />
          <span>
            <strong>Send email</strong>
            <small>
              {form.email
                ? "On: each run can send real emails, with files attached, to addresses in the prompt."
                : "Off: runs can't send email."}
            </small>
          </span>
        </div>
      </div>

      <fieldset className="ask-task-field">
        <legend>Skills</legend>
        <label className="ask-task-check">
          <input type="checkbox" checked={form.toolIds === null} onChange={(event) => set("toolIds", event.target.checked ? null : [])} />
          Every installed skill
        </label>
        {form.toolIds !== null ? (
          options?.tools.length ? (
            <div className="ask-task-tools">
              {options.tools.map((tool) => (
                <label key={tool.id} className="ask-task-check">
                  <input
                    type="checkbox"
                    checked={form.toolIds!.includes(tool.id)}
                    onChange={(event) =>
                      set("toolIds", event.target.checked ? [...form.toolIds!, tool.id] : form.toolIds!.filter((id) => id !== tool.id))
                    }
                  />
                  {tool.name}
                </label>
              ))}
            </div>
          ) : (
            <small>Loading skills…</small>
          )
        ) : null}
      </fieldset>

      <div className="ask-task-row">
        <label className="ask-task-field">
          <span>Time limit (minutes)</span>
          <input
            type="number"
            min={1}
            max={1440}
            value={form.timeoutMinutes ?? ""}
            placeholder="Default"
            onChange={(event) => set("timeoutMinutes", event.target.value ? Math.max(1, Math.min(1440, Math.round(Number(event.target.value)))) : null)}
          />
        </label>
        {options && options.sizes.length > 1 ? (
          <label className="ask-task-field">
            <span>Runner size</span>
            <select value={form.runnerType} onChange={(event) => set("runnerType", event.target.value)}>
              <option value="">Default</option>
              {options.sizes.map((size) => (
                <option key={size.type} value={size.type}>
                  {size.name}
                  {size.needsApproval ? " (needs approval)" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <small className="ask-task-hint">A run that takes longer than the time limit is stopped and shown as an error. Larger runners cost more.</small>

      {error ? (
        <p className="ask-task-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="ask-task-actions">
        <button type="button" className="is-quiet" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" disabled={!ready || saving}>
          {saving ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function TaskList({
  admin,
  store,
  onOpen,
  onNew,
}: {
  admin: WeatherAdmin;
  store: WeatherTasks;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const { tasks, error } = store;
  return (
    <div className="ask-task-page">
      <div className="ask-task-head">
        <h3>Scheduled tasks</h3>
        {admin.role === "admin" ? (
          <button type="button" className="ask-task-new" onClick={onNew}>
            <PlusIcon size={15} /> New task
          </button>
        ) : null}
      </div>
      <p className="ask-task-intro">Prompts the agent runs on a schedule, each run in its own chat. Times are GMT.</p>
      {error ? <p className="ask-task-error">{error}</p> : null}
      {tasks === null && !error ? <p className="ask-task-empty">Loading…</p> : null}
      {tasks?.length === 0 ? <p className="ask-task-empty">No scheduled tasks yet.</p> : null}
      <ul className="ask-task-list">
        {tasks?.map((task) => (
          <li key={task.id}>
            <button type="button" className="ask-task-card" onClick={() => onOpen(task.id)}>
              <span className="ask-task-card-title">
                <StatusDot status={taskDot(task)} />
                <span className={task.enabled ? "" : "is-paused"}>{task.name}</span>
                {task.team ? <UsersIcon size={13} /> : <LockIcon size={13} />}
                {task.pinned ? <PushPinIcon size={13} /> : null}
              </span>
              <span className="ask-task-card-when">
                <ClockIcon size={13} /> {task.enabled ? describeCron(task.cron) : "Paused"}
                {task.lastRun ? ` · last run ${when(task.lastRun.startedAt)}` : ""}
              </span>
              <span className="ask-task-card-prompt">{task.prompt}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TaskDetail({
  id,
  admin,
  store,
  options,
  onBack,
  onOpenChat,
}: {
  id: string;
  admin: WeatherAdmin;
  store: WeatherTasks;
  options: Options | null;
  onBack: () => void;
  onOpenChat: (chatId: string, task?: string) => Promise<boolean>;
}) {
  const [task, setTask] = useState<Task | null>(store.tasks?.find((item) => item.id === id) ?? null);
  const [runs, setRuns] = useState<TaskRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const seen = useRef(false);
  const { markSeen, replace, drop, setEnabled, setPinned } = store;

  const load = useCallback(async () => {
    const result = await taskRequest<{ task: Task; runs: TaskRun[] }>(`/${id}`);
    if (result.ok) {
      setTask(result.task);
      setRuns(result.runs);
      replace(result.task);
      if (!seen.current) {
        seen.current = true;
        markSeen(result.task);
      }
    } else setError(result.error);
  }, [id, markSeen, replace]);

  useEffect(() => {
    void load();
  }, [load]);

  // Follow a run that's going.
  const running = runs?.some((run) => run.status === "running");
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, [running, load]);

  if (!task) {
    return (
      <div className="ask-task-page">
        <button type="button" className="ask-task-back" onClick={onBack}>
          ← All tasks
        </button>
        <p className={error ? "ask-task-error" : "ask-task-empty"}>{error ?? "Loading…"}</p>
      </div>
    );
  }

  const canEdit = task.mine && admin.role === "admin";
  const say = (text: string) => {
    setNotice(text);
    window.setTimeout(() => setNotice((current) => (current === text ? null : current)), 3500);
  };

  if (editing) {
    return (
      <div className="ask-task-page">
        <button type="button" className="ask-task-back" onClick={() => setEditing(false)}>
          ← {task.name}
        </button>
        <h3>Edit task</h3>
        <TaskForm
          initial={fromTask(task)}
          options={options}
          saving={saving}
          error={error}
          submitLabel="Save task"
          onCancel={() => setEditing(false)}
          onSave={async (input) => {
            setSaving(true);
            setError(null);
            const result = await taskRequest<{ task: Task }>(`/${task.id}`, {
              method: "POST",
              body: JSON.stringify({ action: "update", task: input }),
            });
            setSaving(false);
            if (!result.ok) return setError(result.error);
            setTask(result.task);
            replace(result.task);
            setEditing(false);
            say("Task saved");
          }}
        />
      </div>
    );
  }

  const run = async () => {
    setBusy(true);
    const result = await taskRequest<{ chatId: string | null }>(`/${task.id}`, { method: "POST", body: JSON.stringify({ action: "run" }) });
    setBusy(false);
    if (!result.ok) return say(result.error);
    say("Run started. It shows below; open it when it's done.");
    void load();
    void store.refresh();
  };

  const remove = async () => {
    setBusy(true);
    const result = await taskRequest(`/${task.id}`, { method: "DELETE" });
    setBusy(false);
    if (!result.ok) {
      setConfirmDelete(false);
      return say(result.error);
    }
    drop(task.id);
    onBack();
  };

  return (
    <div className="ask-task-page">
      <button type="button" className="ask-task-back" onClick={onBack}>
        ← All tasks
      </button>
      <div className="ask-task-head">
        <h3>
          <StatusDot status={taskDot(task)} /> {task.name}
        </h3>
        {task.mine ? (
          <label className="ask-task-enabled">
            <Switch
              on={task.enabled}
              label={task.enabled ? "Pause task" : "Resume task"}
              onChange={async (value) => {
                setTask({ ...task, enabled: value });
                const result = await setEnabled(task, value);
                if (!result.ok) {
                  setTask({ ...task, enabled: !value });
                  say(result.error);
                }
              }}
            />
            {task.enabled ? "On" : "Paused"}
          </label>
        ) : null}
      </div>
      <p className="ask-task-meta">
        <ClockIcon size={13} /> {describeCron(task.cron)} · {task.team ? "Shared with team" : "Private"}
        {task.email ? " · Can send email" : ""}
        {!task.mine ? " · Made by a colleague: read only here" : ""}
      </p>
      <pre className="ask-task-prompt">{task.prompt}</pre>

      <div className="ask-task-actions is-start">
        {task.mine ? (
          <button type="button" onClick={() => void run()} disabled={busy}>
            Run now
          </button>
        ) : null}
        {canEdit ? (
          <button type="button" className="is-quiet" onClick={() => setEditing(true)}>
            Edit
          </button>
        ) : null}
        <button
          type="button"
          className="is-quiet"
          onClick={async () => {
            const pinned = !task.pinned;
            setTask({ ...task, pinned });
            const result = await setPinned(task, pinned);
            if (!result.ok) {
              setTask({ ...task, pinned: !pinned });
              say(result.error);
            }
          }}
        >
          <PushPinIcon size={14} /> {task.pinned ? "Unpin" : "Pin to sidebar"}
        </button>
        {canEdit && !confirmDelete ? (
          <button type="button" className="is-quiet is-danger-text" onClick={() => setConfirmDelete(true)}>
            <TrashIcon size={14} /> Delete
          </button>
        ) : null}
      </div>
      {confirmDelete ? (
        <div className="ask-task-confirm" role="alertdialog" aria-label="Delete task">
          <p>
            Delete &ldquo;{task.name}&rdquo;? Its schedule stops. Chats from earlier runs stay. This can&apos;t be undone.
          </p>
          <div className="ask-task-actions is-start">
            <button type="button" className="is-quiet" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button type="button" className="is-danger" onClick={() => void remove()} disabled={busy}>
              Delete task
            </button>
          </div>
        </div>
      ) : null}
      {notice ? (
        <p className="ask-task-notice" role="status">
          {notice}
        </p>
      ) : null}

      <h4 className="ask-task-subhead">Runs</h4>
      {runs === null ? <p className="ask-task-empty">Loading…</p> : null}
      {runs?.length === 0 ? <p className="ask-task-empty">No runs yet.</p> : null}
      <ul className="ask-task-runs">
        {runs?.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="ask-task-run"
              disabled={!item.chatId}
              onClick={async () => {
                if (!item.chatId) return;
                const ok = await onOpenChat(item.chatId, task.id);
                if (!ok) say("Couldn't open that run's chat.");
              }}
            >
              <span className="ask-task-run-top">
                <StatusDot status={item.status} />
                <strong>{STATUS_TEXT[item.status]}</strong>
                <span>
                  {when(item.startedAt)}
                  {item.trigger === "manual" ? " · started by hand" : ""}
                </span>
              </span>
              {item.summary || item.error ? <span className="ask-task-run-text">{item.summary ?? item.error}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TaskView({
  view,
  setView,
  admin,
  store,
  onOpenChat,
}: {
  view: TaskViewState;
  setView: (view: TaskViewState | null) => void;
  admin: WeatherAdmin;
  store: WeatherTasks;
  onOpenChat: (chatId: string, task?: string) => Promise<boolean>;
}) {
  const options = useOptions();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="ask-scroll ask-task-scroll">
      {view.kind === "list" ? (
        <TaskList admin={admin} store={store} onOpen={(id) => setView({ kind: "task", id })} onNew={() => setView({ kind: "new" })} />
      ) : view.kind === "new" ? (
        <div className="ask-task-page">
          <button type="button" className="ask-task-back" onClick={() => setView({ kind: "list" })}>
            ← All tasks
          </button>
          <h3>New scheduled task</h3>
          <TaskForm
            initial={blank}
            options={options}
            saving={saving}
            error={error}
            submitLabel="Create task"
            onCancel={() => setView({ kind: "list" })}
            onSave={async (input) => {
              setSaving(true);
              setError(null);
              const result = await taskRequest<{ task: Task }>("", { method: "POST", body: JSON.stringify(input) });
              setSaving(false);
              if (!result.ok) return setError(result.error);
              store.replace(result.task);
              setView({ kind: "task", id: result.task.id });
            }}
          />
        </div>
      ) : (
        <TaskDetail
          key={view.id}
          id={view.id}
          admin={admin}
          store={store}
          options={options}
          onBack={() => setView({ kind: "list" })}
          onOpenChat={onOpenChat}
        />
      )}
    </div>
  );
}
