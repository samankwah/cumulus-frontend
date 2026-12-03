"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { groupLabel, type HistoryEntry } from "@/lib/chat/history";

import { AssistantMark, MoreIcon, NewChatIcon, SearchIcon, TrashIcon, UserCircleIcon } from "./icons";
import SidebarAccount, { type WeatherAdmin } from "./sidebar-account";
import SidebarMember, { type WeatherMember } from "./sidebar-member";
import type { TaskViewState } from "./task-view";

/** The wide panel's left column: new chat, search and this browser's past conversations. */
export default function ChatSidebar({
  history,
  currentId,
  onNew,
  onOpen,
  onRemove,
  admin,
  member,
  accountsAvailable,
  onOpenMemberChat,
  onOpenRemote,
  busy,
  taskView,
  onTaskView,
  accountCurrentId,
}: {
  history: HistoryEntry[];
  currentId: string;
  onNew: () => void;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  /** A signed-in Cumulus admin sees the Weather Skills account's chats instead of this browser's. */
  admin: WeatherAdmin | null;
  /** A signed-in public member sees their own chats from every device instead of this browser's. */
  member: WeatherMember | null;
  /** Public sign-up is switched on (the panel then offers "Sign in"). */
  accountsAvailable: boolean;
  onOpenMemberChat: (id: string) => Promise<boolean>;
  onOpenRemote: (id: string) => Promise<boolean>;
  /** An answer is being written (the account list refreshes when it's done). */
  busy: boolean;
  /** The open chat as the account list names it ("ws:<Weather Skills id>"). */
  accountCurrentId: string;
  /** The scheduled-tasks view open in the main column, if any. */
  taskView: TaskViewState | null;
  onTaskView: (view: TaskViewState | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close the row menu on an outside click or Escape.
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
  useEffect(() => setConfirming(false), [menuFor]);

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = needle ? history.filter((chat) => chat.title.toLowerCase().includes(needle)) : history;
    const now = Date.now();
    const out: { label: string; chats: HistoryEntry[] }[] = [];
    for (const chat of [...list].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const label = groupLabel(chat.updatedAt, now);
      const group = out[out.length - 1];
      if (group?.label === label) group.chats.push(chat);
      else out.push({ label, chats: [chat] });
    }
    return out;
  }, [history, query]);

  const searchBox = (
    <label className="ask-side-search">
      <SearchIcon size={16} />
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search"
        aria-label="Search your chats"
      />
    </label>
  );

  if (admin) {
    // Signed-in Cumulus admins: the Weather Skills account's sidebar, laid out as on chat.weather-skills.org.
    return (
      <nav className="ask-side is-account" aria-label="Your chats">
        <button type="button" className="ask-side-new" onClick={onNew}>
          <AssistantMark size={19} />
          <span>New weather chat</span>
          <NewChatIcon size={17} className="ask-side-new-edit" />
        </button>
        <SidebarAccount
          admin={admin}
          query={query}
          currentId={taskView ? "" : accountCurrentId}
          onOpen={onOpenRemote}
          onDeletedCurrent={onNew}
          busy={busy}
          taskView={taskView}
          onTaskView={onTaskView}
          search={searchBox}
        />
      </nav>
    );
  }

  if (member) {
    return (
      <nav className="ask-side is-account" aria-label="Your chats">
        <button type="button" className="ask-side-new" onClick={onNew}>
          <AssistantMark size={19} />
          <span>New weather chat</span>
          <NewChatIcon size={17} className="ask-side-new-edit" />
        </button>
        <SidebarMember
          member={member}
          query={query}
          currentId={accountCurrentId}
          onOpen={onOpenMemberChat}
          onRemovedCurrent={onNew}
          busy={busy}
          search={searchBox}
        />
      </nav>
    );
  }

  return (
    <nav className="ask-side" aria-label="Your chats">
      <button type="button" className="ask-side-new" onClick={onNew}>
        <NewChatIcon size={17} />
        <span>New chat</span>
      </button>
      {searchBox}
        <>
      <div className="ask-side-list">
        {groups.length === 0 ? (
          <p className="ask-side-empty">{query ? "No chats match." : "Your chats will appear here."}</p>
        ) : (
          groups.map((group) => (
            <section key={group.label} className="ask-side-group">
              <h3>{group.label}</h3>
              <ul>
                {group.chats.map((chat) => (
                  <li key={chat.id} className={`ask-side-item${chat.id === currentId ? " is-current" : ""}`}>
                    <button
                      type="button"
                      className="ask-side-open"
                      onClick={() => onOpen(chat.id)}
                      aria-current={chat.id === currentId ? "page" : undefined}
                      title={chat.title}
                    >
                      {chat.title}
                    </button>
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
                            <p>Remove this chat from this browser?</p>
                            <div className="ask-side-menu-row">
                              <button type="button" className="is-quiet" onClick={() => setMenuFor(null)}>
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="is-danger"
                                role="menuitem"
                                onClick={() => {
                                  setMenuFor(null);
                                  onRemove(chat.id);
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </>
                        ) : (
                          <button type="button" role="menuitem" className="ask-side-menu-item" onClick={() => setConfirming(true)}>
                            <TrashIcon size={15} />
                            Delete
                          </button>
                        )}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
      {accountsAvailable ? (
        <div className="ask-signin-card">
          <div className="ask-signin-head">
            <span className="ask-signin-icon" aria-hidden="true">
              <UserCircleIcon size={20} />
            </span>
            <span>
              <strong>Keep your chats</strong>
              <small>Chats are saved in this browser only. Sign in to see them on every device.</small>
            </span>
          </div>
          <div className="ask-signin-actions">
            <a className="ask-btn-pill is-primary" href="/account/login">
              Sign in
            </a>
            <a className="ask-btn-pill is-outline" href="/account/signup">
              Sign up
            </a>
          </div>
        </div>
      ) : (
        <p className="ask-side-note">Chats are kept in this browser only.</p>
      )}
        </>
    </nav>
  );
}
