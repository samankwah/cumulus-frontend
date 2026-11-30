"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { groupLabel } from "@/lib/chat/history";

import {
  ArchiveIcon,
  BuildingIcon,
  ChatCloudIcon,
  ChevronIcon,
  EditIcon,
  LinkIcon,
  LockIcon,
  MoreIcon,
  ClockIcon,
  PushPinIcon,
  TrashIcon,
  UsersIcon,
  WorkspaceIcon,
} from "./icons";
import { StatusDot, type TaskViewState } from "./task-view";
import { taskDot, type WeatherTasks } from "./use-weather-tasks";

/**
 * The Weather Skills account's chats and organization, for signed-in Cumulus admins: the same
 * Private / Team chat lists as chat.weather-skills.org, opened in the panel.
 */

export type WeatherAdmin = { name: string; role: "admin" | "editor" };

type AccountChat = { id: string; title: string; updatedAt: number; team: boolean; ownerName: string; mine: boolean };
type Org = { name: string; monthlyLimitUsd: number | null; spentUsd: number };

const usd = (value: number) =>
  `US$${value.toLocaleString("en-GB", { maximumFractionDigits: value >= 100 ? 0 : 2 })}`;

async function post(id: string, body: object): Promise<{ ok: boolean; url?: string; error?: string }> {
  try {
    const response = await fetch(`/api/admin/weather/chats/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as { url?: string; error?: string };
    return { ok: response.ok, ...data };
  } catch {
    return { ok: false, error: "You seem to be offline." };
  }
}

export function useWeatherAdmin(active: boolean): WeatherAdmin | null {
  const [admin, setAdmin] = useState<WeatherAdmin | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!active || asked.current) return;
    asked.current = true;
    fetch("/api/admin/weather/me", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: WeatherAdmin | null) => {
        if (data && (data.role === "admin" || data.role === "editor")) setAdmin(data);
      })
      .catch(() => undefined);
  }, [active]);
  return admin;
}

/** "Organization" row: the workspace's name; opens to show this month's spend against its limit. */
function OrgRow() {
  const [org, setOrg] = useState<Org | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    fetch("/api/admin/weather/org", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { org: Org | null } | null) => setOrg(data?.org ?? null))
      .catch(() => undefined);
  }, []);
  const share = org?.monthlyLimitUsd ? Math.min(1, org.spentUsd / org.monthlyLimitUsd) : null;
  return (
    <div className="ask-side-org">
      <button type="button" className="ask-side-nav" onClick={() => setOpen((value) => !value)} aria-expanded={open} disabled={!org}>
        <BuildingIcon size={17} />
        <span>Organization</span>
        {org ? <span className="ask-side-org-name">{org.name}</span> : null}
        <ChevronIcon size={14} className={`ask-side-chevron${open ? " is-open" : ""}`} />
      </button>
      {open && org ? (
        <div className="ask-side-org-detail">
          <span className={`ask-side-org-spend${share !== null && share >= 0.9 ? " is-high" : ""}`}>
            {usd(org.spentUsd)}
            {org.monthlyLimitUsd ? ` of ${usd(org.monthlyLimitUsd)}` : ""} spent this month
          </span>
          {share !== null ? (
            <span className="ask-side-org-bar" aria-hidden="true">
              <span style={{ width: `${Math.round(share * 100)}%` }} />
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A collapsible heading with a chevron, like the Weather Skills sidebar's sections and day groups. */
function Fold({ title, level, children }: { title: string; level: "section" | "group"; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section className={level === "section" ? "ask-side-section" : "ask-side-group"}>
      <button type="button" className={`ask-side-fold is-${level}`} onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <ChevronIcon size={level === "section" ? 14 : 12} className={`ask-side-chevron${open ? " is-open" : ""}`} />
        {title}
      </button>
      {open ? children : null}
    </section>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join("") || "?";

type Pending = { id: string; kind: "share" | "delete" } | null;

export default function SidebarAccount({
  admin,
  query,
  currentId,
  onOpen,
  onDeletedCurrent,
  tasks,
  taskView,
  onTaskView,
  search,
}: {
  admin: WeatherAdmin;
  query: string;
  /** "ws:<id>" when an account chat is open. */
  currentId: string;
  onOpen: (id: string) => Promise<boolean>;
  onDeletedCurrent: () => void;
  tasks: WeatherTasks | null;
  taskView: TaskViewState | null;
  onTaskView: (view: TaskViewState | null) => void;
  /** The search box, placed under the top rows as on chat.weather-skills.org. */
  search: React.ReactNode;
}) {
  const [chats, setChats] = useState<AccountChat[]>([]);
  const [pinned, setPinned] = useState<AccountChat[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (next: number) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/weather/chats?page=${next}`, { cache: "no-store" });
      const data = (await response.json()) as { chats?: AccountChat[]; pinned?: AccountChat[]; more?: boolean; error?: string };
      if (!response.ok || !data.chats) throw new Error(data.error ?? "Couldn't load the chats.");
      setChats((current) => (next === 1 ? data.chats! : [...current, ...data.chats!.filter((c) => !current.some((o) => o.id === c.id))]));
      if (next === 1) setPinned(data.pinned ?? []);
      setMore(!!data.more);
      setPage(next);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't load the chats.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(1);
  }, [load]);

  // A new question in an account chat moves it up: refresh when the panel switches chats.
  const lastCurrent = useRef(currentId);
  useEffect(() => {
    if (lastCurrent.current !== currentId) {
      lastCurrent.current = currentId;
      if (!currentId.startsWith("ws:")) void load(1);
    }
  }, [currentId, load]);

  useEffect(() => {
    if (!menuFor) return;
    const onDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuFor(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuFor(null);
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [menuFor]);
  useEffect(() => setPending(null), [menuFor]);

  const pinnedIds = useMemo(() => new Set(pinned.map((chat) => chat.id)), [pinned]);
  const sections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const match = (chat: AccountChat) =>
      !needle || chat.title.toLowerCase().includes(needle) || chat.ownerName.toLowerCase().includes(needle);
    const rest = chats.filter((chat) => !pinnedIds.has(chat.id) && match(chat));
    const group = (list: AccountChat[]) => {
      const out: { label: string; chats: AccountChat[] }[] = [];
      const now = Date.now();
      for (const chat of list) {
        const label = groupLabel(chat.updatedAt, now);
        const last = out[out.length - 1];
        if (last?.label === label) last.chats.push(chat);
        else out.push({ label, chats: [chat] });
      }
      return out;
    };
    return {
      pinned: pinned.filter(match),
      mine: group(rest.filter((chat) => !chat.team)),
      team: group(rest.filter((chat) => chat.team)),
    };
  }, [chats, pinned, pinnedIds, query]);

  const update = (id: string, change: Partial<AccountChat>) => {
    setChats((list) => list.map((chat) => (chat.id === id ? { ...chat, ...change } : chat)));
    setPinned((list) => list.map((chat) => (chat.id === id ? { ...chat, ...change } : chat)));
  };
  const drop = (id: string) => {
    setChats((list) => list.filter((chat) => chat.id !== id));
    setPinned((list) => list.filter((chat) => chat.id !== id));
  };
  const say = (id: string, text: string) => {
    setFlash({ id, text });
    window.setTimeout(() => setFlash((current) => (current?.id === id ? null : current)), 2600);
  };

  const act = async (chat: AccountChat, body: Record<string, unknown>, onOk: (url?: string) => void) => {
    setMenuFor(null);
    const result = await post(chat.id, body);
    if (result.ok) onOk(result.url);
    else say(chat.id, result.error ?? "That didn't work.");
  };

  const open = async (chat: AccountChat) => {
    setOpening(chat.id);
    const ok = await onOpen(chat.id);
    setOpening(null);
    if (!ok) say(chat.id, "Couldn't open this chat.");
  };

  const remove = async (chat: AccountChat) => {
    setMenuFor(null);
    try {
      const response = await fetch(`/api/admin/weather/chats/${encodeURIComponent(chat.id)}`, { method: "DELETE" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        say(chat.id, data.error ?? "Couldn't delete it.");
        return;
      }
      drop(chat.id);
      if (currentId === `ws:${chat.id}`) onDeletedCurrent();
    } catch {
      say(chat.id, "You seem to be offline.");
    }
  };

  const saveRename = async (chat: AccountChat) => {
    const title = renameText.trim();
    setRenaming(null);
    if (!title || title === chat.title) return;
    const before = chat.title;
    update(chat.id, { title });
    const result = await post(chat.id, { action: "rename", title });
    if (!result.ok) {
      update(chat.id, { title: before });
      say(chat.id, result.error ?? "Couldn't rename it.");
    }
  };

  const row = (chat: AccountChat) => {
    const isCurrent = currentId === `ws:${chat.id}`;
    const isPinned = pinnedIds.has(chat.id);
    return (
      <li key={chat.id} className={`ask-side-item${isCurrent ? " is-current" : ""}`}>
        {renaming === chat.id ? (
          <input
            className="ask-side-rename"
            value={renameText}
            autoFocus
            maxLength={200}
            aria-label="Chat name"
            onChange={(event) => setRenameText(event.target.value)}
            onBlur={() => void saveRename(chat)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void saveRename(chat);
              if (event.key === "Escape") {
                event.stopPropagation();
                setRenaming(null);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="ask-side-open"
            onClick={() => void open(chat)}
            aria-current={isCurrent ? "page" : undefined}
            aria-busy={opening === chat.id}
            title={chat.ownerName && !chat.mine ? `${chat.title} · ${chat.ownerName}` : chat.title}
          >
            <span className="ask-side-title">
              {chat.team && !chat.mine ? <LockIcon size={12} /> : null}
              <ChatCloudIcon size={15} />
              <span>{flash?.id === chat.id ? flash.text : chat.title}</span>
            </span>
            {chat.team && chat.ownerName ? <span className="ask-side-owner">{chat.ownerName}</span> : null}
          </button>
        )}
        {chat.mine ? (
          <button
            type="button"
            className="ask-side-more"
            onClick={() => setMenuFor((current) => (current === chat.id ? null : chat.id))}
            aria-label={`More for ${chat.title}`}
            aria-expanded={menuFor === chat.id}
          >
            <MoreIcon size={16} />
          </button>
        ) : null}
        {menuFor === chat.id ? (
          <div className="ask-side-menu" ref={menuRef} role="menu">
            {pending?.id === chat.id && pending.kind === "share" ? (
              <>
                <p>Anyone with the link can read this chat for 30 days. Create a link?</p>
                <div className="ask-side-menu-row">
                  <button type="button" className="is-quiet" onClick={() => setMenuFor(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() =>
                      void act(chat, { action: "share" }, (url) => {
                        if (url) void navigator.clipboard?.writeText(url).catch(() => undefined);
                        say(chat.id, url ? "Link copied" : "Link created");
                      })
                    }
                  >
                    Create link
                  </button>
                </div>
              </>
            ) : pending?.id === chat.id && pending.kind === "delete" ? (
              <>
                <p>Delete &ldquo;{chat.title}&rdquo; from Weather Skills? This can&apos;t be undone.</p>
                <div className="ask-side-menu-row">
                  <button type="button" className="is-quiet" onClick={() => setMenuFor(null)}>
                    Cancel
                  </button>
                  <button type="button" className="is-danger" role="menuitem" onClick={() => void remove(chat)}>
                    Delete
                  </button>
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="ask-side-menu-item is-plain"
                  onClick={() => {
                    setMenuFor(null);
                    setRenameText(chat.title);
                    setRenaming(chat.id);
                  }}
                >
                  <EditIcon size={15} /> Rename
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ask-side-menu-item is-plain"
                  onClick={() =>
                    void act(chat, { action: "pin" }, () =>
                      setPinned((list) => (isPinned ? list.filter((item) => item.id !== chat.id) : [chat, ...list])),
                    )
                  }
                >
                  <PushPinIcon size={15} /> {isPinned ? "Unpin" : "Pin"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ask-side-menu-item is-plain"
                  onClick={() =>
                    void act(chat, { action: "visibility", team: !chat.team }, () => {
                      update(chat.id, { team: !chat.team });
                      say(chat.id, chat.team ? "Moved to private" : "Shared with team");
                    })
                  }
                >
                  {chat.team ? <LockIcon size={15} /> : <UsersIcon size={15} />} {chat.team ? "Move to private" : "Share with team"}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ask-side-menu-item is-plain"
                  onClick={() => setPending({ id: chat.id, kind: "share" })}
                >
                  <LinkIcon size={15} /> Copy share link
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ask-side-menu-item is-plain"
                  onClick={() => void act(chat, { action: "archive" }, () => drop(chat.id))}
                >
                  <ArchiveIcon size={15} /> Archive
                </button>
                {admin.role === "admin" ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="ask-side-menu-item"
                    onClick={() => setPending({ id: chat.id, kind: "delete" })}
                  >
                    <TrashIcon size={15} /> Delete
                  </button>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </li>
    );
  };

  const groups = (title: string, list: { label: string; chats: AccountChat[] }[]) =>
    list.length ? (
      <Fold title={title} level="section">
        {list.map((group) => (
          <Fold key={group.label} title={group.label} level="group">
            <ul>{group.chats.map(row)}</ul>
          </Fold>
        ))}
      </Fold>
    ) : null;

  const needle = query.trim().toLowerCase();
  const pinnedTasks = (tasks?.tasks ?? []).filter((task) => task.pinned && (!needle || task.name.toLowerCase().includes(needle)));
  const unseen = (tasks?.tasks ?? []).filter((task) => {
    const dot = taskDot(task);
    return dot && dot !== "running" && !task.pinned;
  }).length;

  return (
    <>
      <div className="ask-side-top">
        <a className="ask-side-nav" href="https://chat.weather-skills.org/workspace" target="_blank" rel="noopener noreferrer">
          <WorkspaceIcon size={17} />
          <span>Workspace</span>
        </a>
        <button
          type="button"
          className={`ask-side-nav${taskView?.kind === "list" || taskView?.kind === "new" ? " is-current" : ""}`}
          onClick={() => onTaskView({ kind: "list" })}
        >
          <ClockIcon size={17} />
          <span>Scheduled tasks</span>
          {unseen ? (
            <span className="ask-side-badge" aria-label={`${unseen} new results`}>
              {unseen}
            </span>
          ) : null}
        </button>
        <OrgRow />
      </div>
      <div className="ask-side-divider" />
      {search}
      <div className="ask-side-list">
        {pinnedTasks.length ? (
          <Fold title="Scheduled tasks" level="section">
            <ul>
              {pinnedTasks.map((task) => {
                const current = taskView?.kind === "task" && taskView.id === task.id;
                return (
                  <li key={task.id} className={`ask-side-item${current ? " is-current" : ""}`}>
                    <button
                      type="button"
                      className="ask-side-open"
                      onClick={() => onTaskView({ kind: "task", id: task.id })}
                      aria-current={current ? "page" : undefined}
                      title={task.name}
                    >
                      <span className="ask-side-title">
                        <ClockIcon size={15} />
                        <span className={task.enabled ? "" : "is-paused"}>{task.name}</span>
                        <StatusDot status={taskDot(task)} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Fold>
        ) : null}
        {sections.pinned.length ? (
          <Fold title="Pinned chats" level="section">
            <ul>{sections.pinned.map(row)}</ul>
          </Fold>
        ) : null}
        {groups("Private chats", sections.mine)}
        {groups("Team chats", sections.team)}
        {error ? (
          <p className="ask-side-empty">
            {error}{" "}
            <button type="button" className="ask-side-link" onClick={() => void load(page || 1)}>
              Try again
            </button>
          </p>
        ) : null}
        {!error && !loading && !chats.length ? <p className="ask-side-empty">No chats yet.</p> : null}
        {more && !error ? (
          <button type="button" className="ask-side-more-btn" onClick={() => void load(page + 1)} disabled={loading}>
            {loading ? "Loading…" : "Show older chats"}
          </button>
        ) : loading ? (
          <p className="ask-side-empty">Loading…</p>
        ) : null}
      </div>
      <div className="ask-side-user" title="Signed in to the Cumulus admin. These are the Weather Skills account's chats and tasks.">
        <span className="ask-side-avatar" aria-hidden="true">
          {initials(admin.name)}
        </span>
        <span className="ask-side-user-text">
          <strong>{admin.name}</strong>
          <small>Cumulus {admin.role}</small>
        </span>
      </div>
    </>
  );
}
