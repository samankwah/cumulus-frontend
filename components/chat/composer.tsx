"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { formatBytes } from "@/lib/chat/files";
import type { ChatAttachment, ChatOptions, ChatTool } from "@/lib/chat/types";
import { CHAT_FILE_EXTENSIONS, CHAT_MAX_CHARS, CHAT_MAX_FILE_BYTES, CHAT_MAX_FILES } from "@/lib/chat/types";

import {
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  FileIcon,
  GlobeIcon,
  MicIcon,
  PinIcon,
  PlusIcon,
  SendIcon,
  StopIcon,
  WrenchIcon,
} from "./icons";
import AddMenu from "./add-menu";
import { type DictationError, useDictation } from "./use-dictation";

/**
 * The question box, laid out like the Weather Skills chat bar: the text on top, then a row with
 * the "+" menu (files, photo, map view, earlier files, switches, skills), the skills picker, the
 * web search and file reading switches, voice input and send.
 */

type Upload = { key: string; name: string; size: number } & (
  | { status: "uploading" }
  | { status: "ready"; file: ChatAttachment }
  | { status: "error"; message: string }
);

type Settings = { toolIds: string[] | null; webSearch: boolean; fileReading: boolean };

const SETTINGS_KEY = "cumulus-chat-composer";
const DEFAULT_SETTINGS: Settings = { toolIds: null, webSearch: false, fileReading: true };

/** The visitor's skill and switch choices (also used when a question is edited and re-sent). */
export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? "null") as Partial<Settings> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_SETTINGS;
    return {
      toolIds: Array.isArray(raw.toolIds) ? raw.toolIds.filter((id): id is string => typeof id === "string") : null,
      webSearch: raw.webSearch === true,
      fileReading: raw.fileReading !== false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(settings: Settings) {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* private mode: the switches still work for this visit */
  }
}

/** "clim-fetch@0.0.15" → "clim-fetch"; long upstream ids stay out of sight. */
function toolLabel(tool: ChatTool): string {
  return tool.name.replace(/@[\w.-]+$/, "");
}

const MIC_ERRORS: Record<DictationError, string> = {
  denied: "Microphone access is blocked. Allow it in your browser's site settings to speak your question.",
  "no-speech": "Didn't catch anything. Tap the mic and speak your question.",
  "no-mic": "No microphone was found. Check that one is connected, or type your question.",
  unavailable: "Voice input isn't available in this browser right now. Try Chrome or Edge, or type your question.",
  failed: "Couldn't hear that. Please try again.",
};

const isCoarsePointer =() => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

export type ComposerProps = {
  draft: string;
  setDraft: (value: string | ((current: string) => string)) => void;
  inputRef: React.RefObject<HTMLTextAreaElement>;
  placeholder: string;
  working: boolean;
  blocked: boolean;
  /** Sends the question; resolves false when it didn't go (the attachments are then kept). */
  onSend: (text: string, options: ChatOptions) => Promise<boolean>;
  onStop: () => void;
  upload: (file: File) => Promise<{ ok: true; file: ChatAttachment } | { ok: false; message: string }>;
  /** The map-context chip ("Tamale"), with a way to leave it out. */
  contextLabel: string | null;
  onRemoveContext: () => void;
  /** The map view, when the visitor removed its chip and can add it back from the "+" menu. */
  mapLabel?: string | null;
  onIncludeMap?: () => void;
  /** Files attached earlier in this chat, offered again in the "+" menu (already uploaded). */
  recentFiles?: ChatAttachment[];
};

export default function Composer({
  draft,
  setDraft,
  inputRef,
  placeholder,
  working,
  blocked,
  onSend,
  onStop,
  upload,
  contextLabel,
  onRemoveContext,
  mapLabel = null,
  onIncludeMap,
  recentFiles = [],
}: ComposerProps) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [tools, setTools] = useState<ChatTool[] | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolFilter, setToolFilter] = useState("");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState<{ focusFirst: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const dictationBase = useRef("");
  const popId = useId();

  useEffect(() => setSettings(loadSettings()), []);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  // The skills list, once per panel open.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/chat/tools", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { tools?: ChatTool[] } | null) => {
        if (!cancelled && Array.isArray(body?.tools)) setTools(body.tools);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = useMemo(() => {
    if (!tools) return null;
    if (!settings.toolIds) return new Set(tools.map((tool) => tool.id));
    const known = new Set(tools.map((tool) => tool.id));
    return new Set(settings.toolIds.filter((id) => known.has(id)));
  }, [tools, settings.toolIds]);

  const setSelected = (next: Set<string>) => {
    if (!tools) return;
    update({ toolIds: next.size === tools.length ? null : [...next] });
  };

  // Several versions of one skill can be installed: show the version only where names clash.
  const labels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tool of tools ?? []) counts.set(toolLabel(tool), (counts.get(toolLabel(tool)) ?? 0) + 1);
    return new Map((tools ?? []).map((tool) => [tool.id, (counts.get(toolLabel(tool)) ?? 0) > 1 ? tool.name : toolLabel(tool)]));
  }, [tools]);

  const visibleTools = useMemo(() => {
    const query = toolFilter.trim().toLowerCase();
    const list = [...(tools ?? [])].sort((a, b) => (labels.get(a.id) ?? a.name).localeCompare(labels.get(b.id) ?? b.name));
    return query ? list.filter((tool) => `${tool.name} ${tool.description}`.toLowerCase().includes(query)) : list;
  }, [tools, toolFilter, labels]);

  // Close the skills list on an outside click.
  useEffect(() => {
    if (!toolsOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!toolsRef.current?.contains(event.target as Node)) setToolsOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [toolsOpen]);

  // Grow the box with its text, up to ~6 lines.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 168)}px`;
  }, [draft, inputRef]);

  /* Attachments ------------------------------------------------------------------------------- */

  const addFiles = useCallback(
    (list: FileList | File[]) => {
      const files = Array.from(list);
      if (!files.length) return;
      setUploads((current) => {
        const room = CHAT_MAX_FILES - current.filter((item) => item.status !== "error").length;
        const next = [...current];
        files.forEach((file, index) => {
          const key = `${Date.now()}-${index}-${file.name}`;
          const extension = file.name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
          let message: string | null = null;
          if (index >= room) message = `Up to ${CHAT_MAX_FILES} files per question.`;
          else if (file.size > CHAT_MAX_FILE_BYTES) message = "Too big (4 MB at most).";
          else if (!CHAT_FILE_EXTENSIONS.includes(extension)) message = "This type of file can't be attached.";
          if (message) {
            next.push({ key, name: file.name, size: file.size, status: "error", message });
            return;
          }
          next.push({ key, name: file.name, size: file.size, status: "uploading" });
          void upload(file).then((result) =>
            setUploads((items) =>
              items.map((item) =>
                item.key !== key
                  ? item
                  : result.ok
                    ? { key, name: result.file.name, size: result.file.size, status: "ready", file: result.file }
                    : { key, name: item.name, size: item.size, status: "error", message: result.message },
              ),
            ),
          );
        });
        return next;
      });
    },
    [upload],
  );

  const removeUpload = (key: string) => setUploads((items) => items.filter((item) => item.key !== key));

  /** A file from earlier in this chat is already in its workspace: attach it again without uploading. */
  const attachRecent = (file: ChatAttachment) =>
    setUploads((current) => {
      if (current.some((item) => item.status === "ready" && item.file.path === file.path)) return current;
      if (current.filter((item) => item.status !== "error").length >= CHAT_MAX_FILES) return current;
      return [...current, { key: `recent-${file.path}`, name: file.name, size: file.size, status: "ready", file }];
    });

  const closeAdd = useCallback((returnFocus: boolean) => {
    setAddOpen(null);
    if (returnFocus) addRef.current?.focus();
  }, []);
  const uploading = uploads.some((item) => item.status === "uploading");

  /* Voice ------------------------------------------------------------------------------------- */

  const dictation = useDictation(
    (text) => {
      const base = dictationBase.current;
      setDraft(`${base}${base && !/\s$/.test(base) ? " " : ""}${text}`.slice(0, CHAT_MAX_CHARS));
    },
    (error) => setMicError(MIC_ERRORS[error]),
  );

  useEffect(() => {
    if (!micError) return;
    const id = window.setTimeout(() => setMicError(null), 6000);
    return () => window.clearTimeout(id);
  }, [micError]);

  const toggleMic = () => {
    if (dictation.listening) {
      dictation.stop();
      return;
    }
    setMicError(null);
    dictationBase.current = draft;
    dictation.start();
  };

  /* Send -------------------------------------------------------------------------------------- */

  const ready = uploads.filter((item): item is Extract<Upload, { status: "ready" }> => item.status === "ready");
  const hasText = !!draft.trim();
  // A file can go on its own (a default question asks about it); a send pressed while files are
  // still attaching waits for them.
  const canSend = !blocked && (hasText || ready.length > 0 || uploading);
  const [queued, setQueued] = useState(false);

  const submit = async () => {
    if (!canSend || working) return;
    if (uploading) {
      setQueued(true);
      return;
    }
    if (dictation.listening) dictation.stop();
    if (!hasText && !ready.length) return;
    const text = hasText ? draft : ready.length === 1 ? `Please look at the attached file, ${ready[0].name}.` : "Please look at the attached files.";
    const sending = uploads;
    // The files leave the box as the question goes; they come back if it didn't.
    setUploads([]);
    const sent = await onSend(text, {
      toolIds: settings.toolIds && selected ? [...selected] : null,
      webSearch: settings.webSearch,
      fileReading: settings.fileReading,
      files: ready.map((item) => item.file),
    });
    if (!sent) setUploads((current) => [...sending, ...current.filter((item) => !sending.some((old) => old.key === item.key))]);
  };

  // Send a queued question once its files have finished attaching (or failed).
  useEffect(() => {
    if (!queued || uploading) return;
    setQueued(false);
    void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued, uploading]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Escape stops listening first, rather than closing the panel.
    if (event.key === "Escape" && dictation.listening) {
      event.stopPropagation();
      dictation.stop();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && !isCoarsePointer()) {
      event.preventDefault();
      void submit();
    }
  };

  const onPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (event.clipboardData.files.length) {
      event.preventDefault();
      addFiles(event.clipboardData.files);
    }
  };

  const toolCount = selected?.size ?? null;
  const showTop = !!contextLabel || uploads.length > 0;

  return (
    <form
      className={`ask-composer${working ? " is-working" : ""}${dragging ? " is-dragging" : ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onClick={(event) => {
        // A click on the card's empty space puts the cursor in the box, as in the Weather Skills app.
        if (!(event.target as HTMLElement).closest("button, a, input, label, textarea, .ask-tools-pop, .ask-add-menu")) inputRef.current?.focus();
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        setDragging(false);
        addFiles(event.dataTransfer.files);
      }}
    >
      {showTop ? (
        <div className="ask-attachments">
          {contextLabel ? (
            <span className="ask-chip" title="Your questions include what the map is showing">
              <PinIcon size={13} />
              <span>{contextLabel}</span>
              <button type="button" onClick={onRemoveContext} aria-label={`Don't include ${contextLabel}`}>
                <CloseIcon size={12} />
              </button>
            </span>
          ) : null}
          {uploads.map((item) => (
            <span
              key={item.key}
              className={`ask-file is-${item.status}`}
              title={item.status === "error" ? item.message : `${item.name} · ${formatBytes(item.size)}`}
            >
              {item.status === "uploading" ? <span className="ask-spinner" aria-hidden="true" /> : <FileIcon size={14} />}
              <span className="ask-file-name">{item.name}</span>
              <span className="ask-file-meta">{item.status === "error" ? item.message : formatBytes(item.size)}</span>
              <button type="button" onClick={() => removeUpload(item.key)} aria-label={`Remove ${item.name}`}>
                <CloseIcon size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <label htmlFor="ask-input" className="ask-sr">
        Your question
      </label>
      <textarea
        id="ask-input"
        ref={inputRef}
        value={draft}
        rows={1}
        maxLength={CHAT_MAX_CHARS}
        placeholder={dictation.listening ? "Listening…" : ready.length ? "Ask about your file, or just send it" : placeholder}
        enterKeyHint="send"
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        disabled={blocked}
      />

      <div className="ask-toolbar">
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept={CHAT_FILE_EXTENSIONS.join(",")}
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <input
          ref={photoRef}
          type="file"
          hidden
          accept="image/*"
          capture="environment"
          onChange={(event) => {
            if (event.target.files) addFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <div className="ask-add-wrap">
          <button
            ref={addRef}
            type="button"
            className={`ask-tool ask-tool-icon ask-add-trigger${addOpen ? " is-open" : ""}`}
            // A keyboard press (detail 0) puts focus on the first item, as menus do.
            onClick={(event) => setAddOpen((open) => (open ? null : { focusFirst: event.detail === 0 }))}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setAddOpen({ focusFirst: true });
              }
            }}
            aria-haspopup="menu"
            aria-expanded={!!addOpen}
            aria-label="Add files and more"
            title="Add files and more"
          >
            <PlusIcon size={18} />
          </button>
          {addOpen ? (
            <AddMenu
              onClose={closeAdd}
              blocked={blocked}
              coarse={isCoarsePointer()}
              onUpload={() => fileRef.current?.click()}
              onPhoto={() => photoRef.current?.click()}
              mapLabel={onIncludeMap ? mapLabel : null}
              onIncludeMap={() => onIncludeMap?.()}
              recentFiles={recentFiles}
              onAttachRecent={attachRecent}
              webSearch={settings.webSearch}
              fileReading={settings.fileReading}
              onToggle={(key) => update({ [key]: !settings[key] })}
              toolCount={toolCount}
              onOpenSkills={(filter) => {
                setToolFilter(filter);
                setToolsOpen(true);
              }}
              focusFirst={addOpen.focusFirst}
            />
          ) : null}
        </div>

        <div className="ask-tools-wrap" ref={toolsRef}>
          <button
            type="button"
            className={`ask-tool${toolsOpen ? " is-open" : ""}`}
            onClick={() => setToolsOpen((open) => !open)}
            aria-expanded={toolsOpen}
            aria-controls={popId}
            aria-label={toolCount === null ? "Skills" : `Skills: ${toolCount} switched on`}
            title="Skills the assistant may use"
          >
            <WrenchIcon size={15} />
            {toolCount !== null ? (
              <span>
                {toolCount}
                <span className="ask-tool-label"> skills</span>
              </span>
            ) : null}
          </button>
          {toolsOpen ? (
            <div
              className="ask-tools-pop"
              id={popId}
              role="dialog"
              aria-label="Skills"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.stopPropagation();
                  setToolsOpen(false);
                }
              }}
            >
              <div className="ask-tools-head">
                <strong>Skills</strong>
                <span>
                  {toolCount ?? 0} of {tools?.length ?? 0} on
                </span>
                <button type="button" onClick={() => tools && setSelected(new Set(tools.map((tool) => tool.id)))}>
                  All
                </button>
                <button type="button" onClick={() => setSelected(new Set())}>
                  None
                </button>
              </div>
              <input
                type="search"
                className="ask-tools-filter"
                placeholder="Find a skill"
                value={toolFilter}
                onChange={(event) => setToolFilter(event.target.value)}
                aria-label="Find a skill"
                autoFocus={!isCoarsePointer()}
              />
              <ul className="ask-tools-list">
                {tools === null ? <li className="ask-tools-empty">Loading skills…</li> : null}
                {tools !== null && visibleTools.length === 0 ? <li className="ask-tools-empty">No skills match.</li> : null}
                {visibleTools.map((tool) => (
                  <li key={tool.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={selected?.has(tool.id) ?? false}
                        onChange={(event) => {
                          const next = new Set(selected ?? []);
                          if (event.target.checked) next.add(tool.id);
                          else next.delete(tool.id);
                          setSelected(next);
                        }}
                      />
                      <span>
                        <span className="ask-tools-name">{labels.get(tool.id) ?? toolLabel(tool)}</span>
                        {tool.description ? <span className="ask-tools-desc">{tool.description}</span> : null}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className={`ask-tool ask-toggle${settings.webSearch ? " is-on" : ""}`}
          onClick={() => update({ webSearch: !settings.webSearch })}
          aria-pressed={settings.webSearch}
          title={settings.webSearch ? "Web search enabled" : "Web search disabled"}
        >
          <GlobeIcon size={15} />
          <span className="ask-tool-label">{settings.webSearch ? "Web search enabled" : "Web search disabled"}</span>
        </button>

        <button
          type="button"
          className={`ask-tool ask-toggle${settings.fileReading ? " is-on" : ""}`}
          onClick={() => update({ fileReading: !settings.fileReading })}
          aria-pressed={settings.fileReading}
          title={settings.fileReading ? "File reading enabled" : "File reading disabled"}
        >
          {settings.fileReading ? <EyeIcon size={15} /> : <EyeOffIcon size={15} />}
          <span className="ask-tool-label">{settings.fileReading ? "File reading enabled" : "File reading disabled"}</span>
        </button>

        <span className="ask-toolbar-gap" />

        {dictation.supported ? (
          <button
            type="button"
            className={`ask-tool ask-tool-icon ask-mic${dictation.listening ? " is-listening" : ""}`}
            onClick={toggleMic}
            disabled={blocked || working}
            aria-pressed={dictation.listening}
            aria-label={dictation.listening ? "Stop voice input" : "Voice input"}
            title={dictation.listening ? "Stop voice input" : "Voice input"}
          >
            <MicIcon size={17} />
          </button>
        ) : null}

        {working ? (
          <button type="button" className="ask-send is-stop" onClick={onStop} aria-label="Stop answering" title="Stop (Esc)">
            <StopIcon size={12} />
          </button>
        ) : (
          <button
            type="submit"
            className="ask-send"
            disabled={!canSend}
            aria-label="Send question"
            title={uploading ? "Sends once your files finish attaching" : "Send"}
          >
            {queued ? <span className="ask-spinner" aria-hidden="true" /> : <SendIcon size={16} />}
          </button>
        )}
      </div>
      {queued ? (
        <p className="ask-composer-note" role="status">
          Attaching your file… your question will send as soon as it&rsquo;s ready.
        </p>
      ) : null}
      {micError ? (
        <p className="ask-mic-error" role="status">
          {micError}
        </p>
      ) : null}
    </form>
  );
}
