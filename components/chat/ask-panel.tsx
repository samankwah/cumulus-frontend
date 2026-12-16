"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ChatContext, ChatOptions } from "@/lib/chat/types";
import { CHAT_MAX_CHARS } from "@/lib/chat/types";
import type { useWeatherChat } from "@/lib/chat/use-weather-chat";

import { AssistantReply, formatDuration, UserBubble } from "./chat-message";
import ChatSidebar from "./chat-sidebar";
import { useWeatherAdmin } from "./sidebar-account";
import { useWeatherMember } from "./sidebar-member";
import TaskView, { type TaskViewState } from "./task-view";
import { useWeatherTasks } from "./use-weather-tasks";
import Composer, { loadSettings } from "./composer";
import { ArrowDownIcon, CloseIcon, CollapseIcon, ExpandIcon, NewChatIcon, SidebarIcon, UserCircleIcon, WarningIcon } from "./icons";

type Chat = ReturnType<typeof useWeatherChat>;

export type AskPanelProps = {
  chat: Chat;
  /** What the map is showing; sent with questions unless the visitor removes the chip. */
  context: ChatContext | null;
  contextLabel: string | null;
  expanded: boolean;
  /** Fills the whole window, like chat.weather-skills.org. */
  full: boolean;
  onToggleFull: () => void;
  onClose: () => void;
  /** Text to put in the box when the panel opens (from "Ask about this district"). */
  prefill: { text: string; nonce: number } | null;
  isSheet: boolean;
  sheetOffset: number;
  /** Phones: height of the on-screen keyboard over the page, in px. */
  keyboardInset: number;
  onSheetDragStart: (event: React.PointerEvent) => void;
};

function suggestionsFor(area: string | null): string[] {
  if (area) {
    return [
      `How much rain has fallen in ${area} in the last 2 weeks?`,
      `Is ${area} wetter or drier than normal this month?`,
      `Plot the rainfall outlook for ${area} for the next 2 weeks`,
      `Will the next 2 weeks suit planting maize in ${area}?`,
    ];
  }
  return [
    "How much rain fell across Ghana in the last 7 days?",
    "Which parts of Ghana are drier than normal this month?",
    "Map the rainfall forecast for Ghana for the next week",
    "What does the ECMWF outlook say for northern Ghana?",
  ];
}

const isCoarsePointer = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export default function AskPanel({
  chat,
  context,
  contextLabel,
  expanded,
  full,
  onToggleFull,
  onClose,
  prefill,
  isSheet,
  sheetOffset,
  keyboardInset,
  onSheetDragStart,
}: AskPanelProps) {
  const { messages, phase, notice, startedAt, send, upload, stop, reset, resume, canResume, dismissNotice } = chat;
  const showSide = expanded && !isSheet;
  // Only asked once the wide panel opens: a signed-in Cumulus admin also sees the account's chats.
  const admin = useWeatherAdmin(showSide);
  // A signed-in public member sees their own chats from any device (admins take precedence).
  // Checked whenever the panel is open, so the header can offer "Sign in" on phones too.
  const memberState = useWeatherMember(true);
  const signedOut = memberState.available && !memberState.member && !admin;
  const member = admin ? null : memberState.member;
  // The history column starts open where there's room for it beside the conversation.
  // Scheduled tasks (signed-in admins, wide panel) take the conversation's place when open.
  const tasks = useWeatherTasks(!!admin && showSide);
  const [taskView, setTaskView] = useState<TaskViewState | null>(null);
  const showTasks = !!taskView && !!admin && showSide;
  const newChat = () => {
    setTaskView(null);
    reset();
  };
  const openRemote = async (id: string, task?: string) => {
    const ok = await chat.openRemote(id, task);
    if (ok) setTaskView(null);
    return ok;
  };
  const [sideOpen, setSideOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 1200);
  const [draft, setDraft] = useState("");
  const [useContext, setUseContext] = useState(true);
  const [announcement, setAnnouncement] = useState("");
  const [atBottom, setAtBottom] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const working = phase === "working";

  // A new place on the map brings the chip back.
  useEffect(() => setUseContext(true), [contextLabel]);

  useEffect(() => {
    if (!prefill) return;
    setDraft(prefill.text);
    window.requestAnimationFrame(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }, [prefill]);

  // Desktop: focus the box on open. Phones: wait for a tap, so the keyboard doesn't cover the sheet.
  useEffect(() => {
    if (!isCoarsePointer()) inputRef.current?.focus({ preventScroll: true });
  }, []);

  // Stick to the newest message unless the visitor scrolled up to read.
  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 72);
  }, []);
  const scrollToBottom = useCallback((smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);
  // After a question is sent it moves to the top of the view and the answer grows beneath it (as in
  // ChatGPT and Claude), so a long answer is read from its start. A spacer lets the question reach
  // the top while the answer is still short; it shrinks away as the answer grows.
  const [pinCount, setPinCount] = useState(0);
  const [spacer, setSpacer] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);

  const measureSpacer = useCallback(() => {
    const el = scrollRef.current;
    const log = logRef.current;
    if (!el || !log || pinCount === 0) return;
    const rows = log.querySelectorAll<HTMLElement>(".ask-row-user");
    const last = rows[rows.length - 1];
    if (!last) return;
    const below = log.offsetTop + log.offsetHeight - last.offsetTop;
    setSpacer(Math.max(0, el.clientHeight - below - 36));
  }, [pinCount]);

  useLayoutEffect(() => {
    if (pinCount === 0) return;
    measureSpacer();
    const el = scrollRef.current;
    const rows = logRef.current?.querySelectorAll<HTMLElement>(".ask-row-user");
    const last = rows?.[rows.length - 1];
    if (el && last) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      window.requestAnimationFrame(() => el.scrollTo({ top: Math.max(0, last.offsetTop - 16), behavior: reduce ? "auto" : "smooth" }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinCount]);

  useEffect(() => {
    const log = logRef.current;
    if (!log || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureSpacer());
    observer.observe(log);
    return () => observer.disconnect();
  }, [measureSpacer, messages.length]);

  // Opening a past chat from the sidebar shows its latest messages.
  const firstChatId = useRef(chat.chatId);
  useEffect(() => {
    if (chat.chatId === firstChatId.current) return;
    firstChatId.current = chat.chatId;
    setPinCount(0);
    setSpacer(0);
    setAtBottom(true);
    window.requestAnimationFrame(() => scrollToBottom(false));
  }, [chat.chatId, scrollToBottom]);

  // Reopening the panel (or restoring after a reload) shows the latest messages.
  useEffect(() => {
    if (messages.length) scrollToBottom(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Screen readers hear the start and end of an answer, not every streamed word.
  const lastAssistantDone = (() => {
    const last = messages[messages.length - 1];
    return last?.role === "assistant" ? last.done : null;
  })();
  useEffect(() => {
    if (working) setAnnouncement("Working on your answer…");
    else if (lastAssistantDone) setAnnouncement("Answer ready.");
  }, [working, lastAssistantDone]);
  useEffect(() => {
    if (notice) setAnnouncement(notice.message);
  }, [notice]);

  // Countdown for a rate limit.
  useEffect(() => {
    if (!notice?.retryAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [notice?.retryAt]);
  const waitSeconds = notice?.retryAt ? Math.max(0, Math.ceil((notice.retryAt - now) / 1000)) : 0;
  // A colleague's team chat opened from the account sidebar is read-only here.
  const readOnlyOwner = chat.readOnlyOwner;
  const blocked = waitSeconds > 0 || !!readOnlyOwner;

  const area = context?.areaName ?? null;
  const suggestions = useMemo(() => suggestionsFor(area), [area]);

  /** Resolves false when the question didn't go (the box gets it back). */
  const submit = async (text: string, options?: ChatOptions, editOf?: string): Promise<boolean> => {
    const question = text.trim();
    if (!question || working || blocked) return false;
    if (!editOf) setDraft("");
    setPinCount((count) => count + 1);
    const result = await send(question, useContext && context ? context : undefined, options, editOf);
    if (result?.restore) {
      // An edit stays open in its own box; a new question goes back into the input.
      if (!editOf) setDraft((current) => current || result.restore);
      return false;
    }
    return true;
  };

  /** Re-asks an earlier question with new wording, keeping its files and the visitor's switches. */
  const submitEdit = (id: string, files: ChatOptions["files"] | undefined) => (text: string) =>
    submit(text, { ...loadSettings(), files: files ?? [] }, id);

  const onPanelKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (working) void stop();
    else onClose();
  };

  // The account list names chats by their Weather Skills id: read it from the chat token (claim
  // "c"), so a chat started here is highlighted there too.
  const sideCurrentId = useMemo(() => {
    if (chat.chatId.startsWith("ws:") || !chat.token) return chat.chatId;
    try {
      const payload = JSON.parse(atob(chat.token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as { c?: unknown };
      return typeof payload.c === "string" ? `ws:${payload.c}` : chat.chatId;
    } catch {
      return chat.chatId;
    }
  }, [chat.chatId, chat.token]);
  const lastUserText = [...messages].reverse().find((message) => message.role === "user");
  // Files attached earlier in this chat, newest first, for the "+" menu.
  const recentFiles = useMemo(() => {
    const seen = new Set<string>();
    const out: NonNullable<ChatOptions["files"]> = [];
    for (const message of [...messages].reverse()) {
      if (message.role !== "user") continue;
      for (const file of message.files ?? []) {
        if (seen.has(file.path)) continue;
        seen.add(file.path);
        out.push(file);
      }
    }
    return out.slice(0, 5);
  }, [messages]);
  // Asked again with the same files and the visitor's current switches.
  const retry =
    lastUserText?.role === "user" ? () => void submit(lastUserText.text, { ...loadSettings(), files: lastUserText.files ?? [] }) : undefined;
  const remaining = CHAT_MAX_CHARS - draft.length;
  const empty = messages.length === 0;

  return (
    <section
      className={`ask-panel${expanded ? " is-expanded" : ""}${full && !isSheet ? " is-full" : ""}${isSheet ? " is-sheet" : ""}${showSide && sideOpen ? " has-side" : ""}`}
      role={isSheet ? "dialog" : "complementary"}
      aria-modal={isSheet ? true : undefined}
      aria-label="Weather Skill"
      onKeyDown={onPanelKeyDown}
      style={
        isSheet
          ? ({ "--ask-drag": `${sheetOffset}px`, "--ask-keyboard": `${keyboardInset}px` } as React.CSSProperties)
          : undefined
      }
      data-testid="ask-panel"
    >
      {isSheet ? (
        <div className="ask-grabber" onPointerDown={onSheetDragStart} aria-hidden="true">
          <span />
        </div>
      ) : null}
      {showSide && sideOpen ? (
        <ChatSidebar
          history={chat.history}
          currentId={chat.chatId}
          accountCurrentId={sideCurrentId}
          onNew={newChat}
          onOpen={(id) => {
            setTaskView(null);
            chat.open(id);
          }}
          onRemove={chat.remove}
          admin={admin}
          member={member}
          accountsAvailable={memberState.available}
          onOpenMemberChat={async (id) => {
            const ok = await chat.openRemote(id, undefined, "member");
            if (ok) setTaskView(null);
            return ok;
          }}
          onOpenRemote={openRemote}
          busy={working}
          taskView={showTasks ? taskView : null}
          onTaskView={setTaskView}
        />
      ) : null}
      <div className="ask-main">
        <header className="ask-header" onPointerDown={isSheet ? onSheetDragStart : undefined}>
          {showSide ? (
            <button
              type="button"
              className="ask-icon-btn ask-side-toggle"
              onClick={() => setSideOpen((value) => !value)}
              aria-label={sideOpen ? "Hide your chats" : "Show your chats"}
              aria-expanded={sideOpen}
              title={sideOpen ? "Hide chats" : "Show chats"}
            >
              <SidebarIcon size={17} />
            </button>
          ) : null}
          <h2 className="ask-title">Weather Skill</h2>
          <div className="ask-header-actions">
            {signedOut ? (
              <a
                className={`ask-header-signin${isSheet || !expanded ? " is-icon" : ""}`}
                href="/account/login"
                aria-label="Sign in"
                title="Sign in to keep your chats on every device"
              >
                <UserCircleIcon size={17} />
                <span>Sign in</span>
              </a>
            ) : null}
            {!empty || showTasks ? (
              <button type="button" className="ask-icon-btn" onClick={newChat} aria-label="New conversation" title="New conversation">
                <NewChatIcon size={17} />
              </button>
            ) : null}
            {!isSheet ? (
              <button
                type="button"
                className="ask-icon-btn"
                onClick={onToggleFull}
                aria-label={full ? "Exit full screen" : "Open full screen"}
                title={full ? "Exit full screen" : "Full screen"}
              >
                {full ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
              </button>
            ) : null}
            <button type="button" className="ask-icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
              <CloseIcon size={18} />
            </button>
          </div>
        </header>

        {showTasks && admin && taskView ? (
          <TaskView view={taskView} setView={setTaskView} admin={admin} store={tasks} onOpenChat={openRemote} />
        ) : (
          <>
            <div className="ask-scroll" ref={scrollRef} onScroll={onScroll}>
              {empty ? (
                <div className="ask-empty">
                  <h3>{area ? `What would you like to know about ${area}?` : "Ask about rain anywhere in Ghana"}</h3>
                  <ul className="ask-suggestions" aria-label="Suggested questions">
                    {suggestions.map((suggestion) => (
                      <li key={suggestion}>
                        <button type="button" onClick={() => void submit(suggestion, { ...loadSettings(), files: [] })} disabled={blocked}>
                          {suggestion}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="ask-log" ref={logRef} role="log" aria-live="off" aria-label="Conversation">
                  {messages.map((message, index) =>
                    message.role === "user" ? (
                      <UserBubble
                      key={message.id}
                      text={message.text}
                      files={message.files}
                      onEdit={!working && !blocked ? submitEdit(message.id, message.files) : undefined}
                    />
                    ) : (
                      <AssistantReply
                        key={message.id}
                        message={message}
                        token={chat.token}
                        isLast={index === messages.length - 1}
                        startedAt={index === messages.length - 1 ? startedAt : null}
                        onRetry={!working && !blocked ? retry : undefined}
                        rating={chat.ratings[message.id]}
                        onRate={chat.token && !message.id.startsWith("local-") ? (value) => chat.rate(message.id, value) : undefined}
                      />
                    ),
                  )}
                </div>
              )}

              {notice ? (
                <div className={`ask-notice ask-notice-${notice.code}`} role="alert">
                  <WarningIcon size={16} />
                  <div>
                    <p>
                      {notice.message}
                      {blocked ? ` You can ask again in ${formatDuration(waitSeconds)}.` : ""}
                    </p>
                    <div className="ask-notice-actions">
                      {canResume ? (
                        <button type="button" onClick={resume}>
                          Reconnect
                        </button>
                      ) : null}
                      {notice.code === "expired" ? (
                        <button type="button" onClick={reset}>
                          Start a new conversation
                        </button>
                      ) : null}
                      <button type="button" className="is-quiet" onClick={dismissNotice}>
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
              {!empty && spacer > 0 ? <div className="ask-spacer" style={{ height: spacer }} aria-hidden="true" /> : null}
            </div>

            {!atBottom && !empty ? (
              <button
                type="button"
                className="ask-jump"
                onClick={() => {
                  setAtBottom(true);
                  scrollToBottom(true);
                }}
                aria-label="Scroll to latest"
              >
                <ArrowDownIcon size={16} />
              </button>
            ) : null}

            <footer className="ask-footer">
              <Composer
                draft={draft}
                setDraft={setDraft}
                inputRef={inputRef}
                placeholder={
                  readOnlyOwner
                    ? `${readOnlyOwner}'s team chat: read only here. Start a new chat to ask.`
                    : working
                      ? "Working on it…"
                      : area
                        ? `Ask about ${area}…`
                        : "Ask about rainfall in Ghana…"
                }
                working={working}
                blocked={blocked}
                onSend={submit}
                onStop={() => void stop()}
                upload={upload}
                contextLabel={context && contextLabel && useContext ? contextLabel : null}
                onRemoveContext={() => setUseContext(false)}
                mapLabel={context && contextLabel && !useContext ? contextLabel : null}
                onIncludeMap={() => setUseContext(true)}
                recentFiles={recentFiles}
              />
              <p className="ask-disclaimer">
                {remaining <= 200 ? <span className={remaining <= 0 ? "is-over" : ""}>{remaining} characters left · </span> : null}
                AI answers can be wrong. Check official{" "}
                <a href="https://www.meteo.gov.gh" target="_blank" rel="noopener noreferrer">
                  GMet
                </a>{" "}
                forecasts. Powered by{" "}
                <a href="https://weather-skills.org" target="_blank" rel="noopener noreferrer">
                  Weather Skills
                </a>
                .
              </p>
            </footer>
          </>
        )}
      </div>

      <div className="ask-sr" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </section>
  );
}
