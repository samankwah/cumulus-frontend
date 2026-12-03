"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { groupLabel } from "@/lib/chat/history";

import { ChatCloudIcon, ChevronIcon, ClockIcon, EditIcon, MoreIcon, PushPinIcon, TrashIcon, WorkspaceIcon } from "./icons";
import { Fold, importBrowserHistory, initials } from "./sidebar-account";

/* ------------------------------------------------------------------------------------------
 * The sidebar for a signed-in public member: their own chats on any device, their question
 * usage and a read-only view of what the Weather Skill can use. No tasks, organization spend or
 * account-wide actions (those are for Cumulus admins only).
 * ------------------------------------------------------------------------------------------ */

export type WeatherMember = { name: string; email: string };
type MemberState = { member: WeatherMember | null; available: boolean };
type MemberChat = { id: string; title: string; updatedAt: number; pinned: boolean };

/** The signed-in member, checked once the wide panel opens. `available` is false when accounts are off. */
export function useWeatherMember(active: boolean): MemberState {
  const [state, setState] = useState<MemberState>({ member: null, available: false });
  const asked = useRef(false);
  useEffect(() => {
    if (!active || asked.current) return;
    asked.current = true;
    fetch("/api/account/me", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: MemberState | null) => {
        if (data) setState({ member: data.member ?? null, available: !!data.available });
      })
      .catch(() => undefined);
  }, [active]);
  return state;
}

async function post(id: string, body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetch(`/api/account/chats/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: data.error };
  } catch {
    return { ok: false, error: "You seem to be offline." };
  }
}

/** "Your usage" row: questions today against the daily limit, and this month's total. */
function UsageRow({ refreshKey }: { refreshKey: number }) {
  const [usage, setUsage] = useState<{ today: number; month: number; dailyCap: number } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    fetch("/api/account/usage", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setUsage(data))
      .catch(() => undefined);
  }, [refreshKey]);
  const share = usage ? Math.min(1, usage.today / usage.dailyCap) : null;
  return (
    <div className="ask-side-org">
      <button type="button" className="ask-side-nav" onClick={() => setOpen((value) => !value)} aria-expanded={open} disabled={!usage}>
        <ClockIcon size={17} />
        <span>Your usage</span>
        {usage ? <span className="ask-side-org-name">{usage.today} today</span> : null}
        <ChevronIcon size={14} className={`ask-side-chevron${open ? " is-open" : ""}`} />
      </button>
      {open && usage ? (
        <div className="ask-side-org-detail">
          <span className={`ask-side-org-spend${share !== null && share >= 0.9 ? " is-high" : ""}`}>
            {usage.today} of {usage.dailyCap} questions today · {usage.month} this month
          </span>
          <span className="ask-side-org-bar" aria-hidden="true">
            <span style={{ width: `${Math.round((share ?? 0) * 100)}%` }} />
          </span>
          <small className="ask-side-org-note">The daily limit resets at midnight (UTC).</small>
        </div>
      ) : null}
    </div>
  );
}

export default function SidebarMember({
  member,
  query,
  currentId,
  onOpen,
  onRemovedCurrent,
  busy,
  search,
}: {
  member: WeatherMember;
  query: string;
  /** "ws:<id>" when one of the member's chats is open. */
  currentId: string;
  onOpen: (id: string) => Promise<boolean>;
  onRemovedCurrent: () => void;
  busy: boolean;
  search: React.ReactNode;
}) {
  const [chats, setChats] = useState<MemberChat[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [opening, setOpening] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; text: string } | null>(null);
  const [userMenu, setUserMenu] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/account/chats", { cache: "no-store" });
      const data = (await response.json()) as { chats?: MemberChat[]; error?: string };
      if (!response.ok || !data.chats) throw new Error(data.error ?? "Couldn't load your chats.");
      setChats(data.chats);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn't load your chats.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Chats started in this browser before signing in join the account first.
  useEffect(() => {
    void importBrowserHistory("/api/account/chats/import").finally(() => void load());
  }, [load]);

  // A finished answer (or switching chats) refreshes the list and the usage count.
  const lastCurrent = useRef(currentId);
  const wasBusy = useRef(busy);
  useEffect(() => {
    const finished = wasBusy.current && !busy;
    wasBusy.current = busy;
    if (finished || lastCurrent.current !== currentId) {
      lastCurrent.current = currentId;
      void load();
      if (finished) setRefreshKey((key) => key + 1);
    }
  }, [busy, currentId, load]);

  useEffect(() => {
    if (!menuFor && !userMenu) return;
    const onDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuFor(null);
        setUserMenu(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setMenuFor(null);
        setUserMenu(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [menuFor, userMenu]);
  useEffect(() => setConfirming(false), [menuFor]);

  const sections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = chats.filter((chat) => !needle || chat.title.toLowerCase().includes(needle));
    const out: { label: string; chats: MemberChat[] }[] = [];
    const now = Date.now();
    for (const chat of list.filter((item) => !item.pinned)) {
      const label = groupLabel(chat.updatedAt, now);
      const last = out[out.length - 1];
      if (last?.label === label) last.chats.push(chat);
      else out.push({ label, chats: [chat] });
    }
    return { pinned: list.filter((chat) => chat.pinned), groups: out };
  }, [chats, query]);

  const update = (id: string, change: Partial<MemberChat>) =>
    setChats((list) => list.map((chat) => (chat.id === id ? { ...chat, ...change } : chat)));
  const say = (id: string, text: string) => {
    setFlash({ id, text });
    window.setTimeout(() => setFlash((current) => (current?.id === id ? null : current)), 2600);
  };

  const open = async (chat: MemberChat) => {
    setOpening(chat.id);
    const ok = await onOpen(chat.id);
    setOpening(null);
    if (!ok) say(chat.id, "Couldn't open this chat.");
  };

  const togglePin = async (chat: MemberChat) => {
    setMenuFor(null);
    update(chat.id, { pinned: !chat.pinned });
    const result = await post(chat.id, { action: "pin", pinned: !chat.pinned });
    if (!result.ok) {
      update(chat.id, { pinned: chat.pinned });
      say(chat.id, result.error ?? "That didn't work.");
    }
  };

  const remove = async (chat: MemberChat) => {
    setMenuFor(null);
    const result = await post(chat.id, { action: "remove" });
    if (!result.ok) {
      say(chat.id, result.error ?? "Couldn't remove it.");
      return;
    }
    setChats((list) => list.filter((item) => item.id !== chat.id));
    if (currentId === `ws:${chat.id}`) onRemovedCurrent();
  };

  const saveRename = async (chat: MemberChat) => {
    const title = renameText.trim();
    setRenaming(null);
    if (!title || title === chat.title) return;
    update(chat.id, { title });
    const result = await post(chat.id, { action: "rename", title });
    if (!result.ok) {
      update(chat.id, { title: chat.title });
      say(chat.id, result.error ?? "Couldn't rename it.");
    }
  };

  const signOut = async () => {
    await fetch("/api/account/logout", { method: "POST" }).catch(() => undefined);
    window.location.reload();
  };

  const row = (chat: MemberChat) => {
    const isCurrent = currentId === `ws:${chat.id}`;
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
            title={chat.title}
          >
            <span className="ask-side-title">
              <ChatCloudIcon size={15} />
              <span>{flash?.id === chat.id ? flash.text : chat.title}</span>
            </span>
          </button>
        )}
        <button
          type="button"
          className="ask-side-more"
          onClick={() => setMenuFor((current) => (current === chat.id ? null : chat.id))}
          aria-label={`More for ${chat.title}`}
          aria-expanded={menuFor === chat.id}
        >
          <MoreIcon size={16} />
        </button>
        {menuFor === chat.id ? (
          <div className="ask-side-menu" ref={menuRef} role="menu">
            {confirming ? (
              <>
                <p>Remove &ldquo;{chat.title}&rdquo; from your chats?</p>
                <div className="ask-side-menu-row">
                  <button type="button" className="is-quiet" onClick={() => setMenuFor(null)}>
                    Cancel
                  </button>
                  <button type="button" className="is-danger" role="menuitem" onClick={() => void remove(chat)}>
                    Remove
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
                <button type="button" role="menuitem" className="ask-side-menu-item is-plain" onClick={() => void togglePin(chat)}>
                  <PushPinIcon size={15} /> {chat.pinned ? "Unpin" : "Pin"}
                </button>
                <button type="button" role="menuitem" className="ask-side-menu-item" onClick={() => setConfirming(true)}>
                  <TrashIcon size={15} /> Remove
                </button>
              </>
            )}
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <>
      <div className="ask-side-top">
        <a className="ask-side-nav" href="/account/workspace" target="_blank" rel="noopener">
          <WorkspaceIcon size={17} />
          <span>Workspace</span>
        </a>
        <UsageRow refreshKey={refreshKey} />
      </div>
      <div className="ask-side-divider" />
      {search}
      <div className="ask-side-list">
        {sections.pinned.length ? (
          <Fold title="Pinned chats" level="section">
            <ul>{sections.pinned.map(row)}</ul>
          </Fold>
        ) : null}
        {sections.groups.length ? (
          <Fold title="Your chats" level="section">
            {sections.groups.map((group) => (
              <Fold key={group.label} title={group.label} level="group">
                <ul>{group.chats.map(row)}</ul>
              </Fold>
            ))}
          </Fold>
        ) : null}
        {error ? (
          <p className="ask-side-empty">
            {error}{" "}
            <button type="button" className="ask-side-link" onClick={() => void load()}>
              Try again
            </button>
          </p>
        ) : null}
        {!error && !loading && !chats.length ? <p className="ask-side-empty">Your chats will appear here, on every device.</p> : null}
        {loading && !chats.length ? <p className="ask-side-empty">Loading…</p> : null}
      </div>
      <div className="ask-side-user-wrap" ref={userMenu ? menuRef : undefined}>
        <button
          type="button"
          className="ask-side-user is-button"
          onClick={() => setUserMenu((value) => !value)}
          aria-expanded={userMenu}
          aria-haspopup="menu"
        >
          <span className="ask-side-avatar" aria-hidden="true">
            {initials(member.name)}
          </span>
          <span className="ask-side-user-text">
            <strong>{member.name}</strong>
            <small>{member.email}</small>
          </span>
        </button>
        {userMenu ? (
          <div className="ask-side-menu is-user" role="menu">
            <a role="menuitem" className="ask-side-menu-item is-plain" href="/account/settings" target="_blank" rel="noopener">
              Account settings
            </a>
            <button type="button" role="menuitem" className="ask-side-menu-item is-plain" onClick={() => void signOut()}>
              Sign out
            </button>
          </div>
        ) : null}
      </div>
    </>
  );
}
