"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { formatBytes } from "@/lib/chat/files";
import { foldForDisplay, partsToPlainText } from "@/lib/chat/parse-content";
import type { Rating } from "@/lib/chat/history";
import type { ChatAttachment, ChatMessage, ChatPart, ChatStep } from "@/lib/chat/types";
import { CHAT_MAX_CHARS } from "@/lib/chat/types";

import {
  AssistantMark,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  FileIcon,
  RetryIcon,
  SpeakerIcon,
  StopIcon,
  ThumbDownIcon,
  ThumbUpIcon,
  WarningIcon,
} from "./icons";
import Markdown, { artifactUrl } from "./markdown";

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "";
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? `${m} min ${rest}s` : `${m} min`;
}

/** "3 seconds", "2 minutes 5 seconds": the wording of chat.weather-skills.org. */
function spokenDuration(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (!m) return part(s, "second");
  return rest ? `${part(m, "minute")} ${part(rest, "second")}` : part(m, "minute");
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

export function UserBubble({
  text,
  files,
  onEdit,
}: {
  text: string;
  files?: ChatAttachment[];
  /** Re-asks with new wording; resolves false when it didn't go. Absent while a reply is running. */
  onEdit?: (text: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(text);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!editing) return;
    const box = boxRef.current;
    if (!box) return;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }, [editing]);

  // Grow the box with its text.
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 240)}px`;
  }, [value, editing]);

  const cancel = () => {
    setEditing(false);
    setValue(text);
    window.requestAnimationFrame(() => editRef.current?.focus());
  };
  const save = async () => {
    const next = value.trim();
    if (!onEdit || !next || sending) return;
    if (next === text.trim()) {
      cancel();
      return;
    }
    setSending(true);
    const ok = await onEdit(next);
    setSending(false);
    if (ok) setEditing(false);
  };

  return (
    <div className={`ask-row ask-row-user${editing ? " is-editing" : ""}`}>
      <h3 className="ask-sr">You said</h3>
      {files?.length ? (
        <ul className="ask-bubble-files" aria-label="Attached files">
          {files.map((file) => (
            <li key={file.path} title={`${file.name} · ${formatBytes(file.size)}`}>
              <FileIcon size={14} />
              <span>{file.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {editing ? (
        <div className="ask-edit">
          <textarea
            ref={boxRef}
            value={value}
            rows={1}
            maxLength={CHAT_MAX_CHARS}
            aria-label="Edit your question"
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                cancel();
              } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                // As on chat.weather-skills.org: Ctrl/Cmd+Enter sends, Enter starts a new line.
                event.preventDefault();
                void save();
              }
            }}
          />
          <div className="ask-edit-actions">
            <button type="button" className="ask-edit-cancel" onClick={cancel}>
              Cancel
            </button>
            <button type="button" className="ask-edit-send" onClick={() => void save()} disabled={!value.trim() || sending || !onEdit}>
              Send
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="ask-bubble">{text}</div>
          <div className="ask-user-actions">
            {onEdit ? (
              <button
                ref={editRef}
                type="button"
                className="ask-icon-btn"
                onClick={() => {
                  setValue(text);
                  setEditing(true);
                }}
                aria-label="Edit question"
                title="Edit"
              >
                <EditIcon size={15} />
              </button>
            ) : null}
            <button
              type="button"
              className="ask-icon-btn"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(text)
                  .then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                  })
                  .catch(() => undefined);
              }}
              aria-label={copied ? "Copied" : "Copy question"}
              title={copied ? "Copied" : "Copy"}
            >
              {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Spinner() {
  return <span className="ask-spinner" aria-hidden="true" />;
}

function StepIcon({ step }: { step: ChatStep }) {
  if (step.kind === "note") return <span className="ask-step-icon ask-step-dot" aria-hidden="true" />;
  if (!step.done) return <Spinner />;
  if (step.ok === false) {
    return (
      <span className="ask-step-icon ask-step-warn">
        <WarningIcon size={12} />
      </span>
    );
  }
  return (
    <span className="ask-step-icon">
      <CheckIcon size={12} />
    </span>
  );
}

/**
 * The agent's work as one quiet line: while running, the current step with a spinner; when done,
 * a summary ("Worked through 9 steps"). Expands to the full list for anyone curious.
 */
function StepsBlock({ steps, live }: { steps: ChatStep[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const tools = steps.filter((step) => step.kind === "tool");
  const current = [...steps].reverse().find((step) => !step.done) ?? (live ? steps[steps.length - 1] : null);
  const total = steps.reduce((sum, step) => sum + (step.seconds ?? 0), 0);
  const called = tools.length ? `called ${tools.length} skill${tools.length === 1 ? "" : "s"}` : "";
  const thought = total >= 1 ? `Thought for ${spokenDuration(total)}` : "";
  const summary = live && current
    ? current.label
    : thought && called
      ? `${thought}, ${called}`
      : thought || (called ? called[0].toUpperCase() + called.slice(1) : "Thought it through");

  return (
    <div className={`ask-steps${live ? " is-live" : ""}${open ? " is-open" : ""}`}>
      <button type="button" className="ask-steps-summary" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {live ? <Spinner /> : <span className="ask-steps-dot" aria-hidden="true" />}
        <span className="ask-steps-label">{summary}</span>
        <ChevronIcon size={14} className="ask-steps-chevron" />
      </button>
      {open ? (
        <ol className="ask-step-list">
          {steps.map((step) => (
            <li key={step.id} className={`ask-step ask-step-${step.kind}`}>
              <StepIcon step={step} />
              <div className="ask-step-body">
                <span className="ask-step-label">{step.label}</span>
                {step.kind !== "tool" && step.detail ? <p className="ask-step-detail">{step.detail}</p> : null}
              </div>
              {step.done && step.seconds ? <span className="ask-step-time">{formatDuration(step.seconds)}</span> : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

/** The agent can show a chart a moment before the file is written: wait and try again. */
const CHART_RETRY_SECONDS = [2, 4, 8, 15];

function ChartImage({ src: baseSrc, alt, filename }: { src: string; alt: string; filename: string }) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const retryTimer = useRef<number | undefined>(undefined);
  const src = attempt ? `${baseSrc}&r=${attempt}` : baseSrc;
  const [zoomed, setZoomed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!zoomed) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setZoomed(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      openerRef.current?.focus();
    };
  }, [zoomed]);

  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  const onError = () => {
    const wait = CHART_RETRY_SECONDS[attempt];
    if (wait === undefined) {
      setState("error");
      return;
    }
    retryTimer.current = window.setTimeout(() => setAttempt((value) => value + 1), wait * 1000);
  };

  if (state === "error") {
    return (
      <div className="ask-chart ask-chart-error" role="note">
        <WarningIcon size={16} />
        <span>The chart couldn&apos;t be loaded.</span>
        <button
          type="button"
          className="ask-chart-retry"
          onClick={() => {
            setState("loading");
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <figure className={`ask-chart${state === "ready" ? " is-ready" : ""}`}>
      <button ref={openerRef} type="button" className="ask-chart-open" onClick={() => setZoomed(true)} aria-label={`Enlarge: ${alt}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} loading="lazy" onLoad={() => setState("ready")} onError={onError} />
      </button>
      <figcaption>
        <span>{filename}</span>
        <a href={src} download={filename} className="ask-icon-btn" aria-label="Download chart" title="Download">
          <DownloadIcon size={15} />
        </a>
      </figcaption>
      {zoomed ? (
        <div className="ask-lightbox" role="dialog" aria-modal="true" aria-label={alt} onClick={() => setZoomed(false)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} onClick={(event) => event.stopPropagation()} />
          <div className="ask-lightbox-bar" onClick={(event) => event.stopPropagation()}>
            <a href={src} download={filename} className="ask-lightbox-btn">
              <DownloadIcon size={16} /> Download
            </a>
            <button ref={closeRef} type="button" className="ask-lightbox-btn" onClick={() => setZoomed(false)}>
              <CloseIcon size={16} /> Close
            </button>
          </div>
        </div>
      ) : null}
    </figure>
  );
}

function renderPart(part: ChatPart, index: number, token: string | null, live: boolean) {
  if (part.type === "text") return <Markdown key={`t${index}`} text={part.text} token={token} />;
  if (part.type === "steps") return <StepsBlock key={`s${index}`} steps={part.steps} live={live} />;
  const src = artifactUrl(token, part.path);
  if (!src) return null;
  return <ChartImage key={`i${index}`} src={src} alt={part.alt} filename={part.path.split("/").pop() ?? part.path} />;
}

const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

/** The utterance being read now, across every reply: starting another reply ends this one. */
let activeUtterance: SpeechSynthesisUtterance | null = null;

/** Reads a reply aloud with the browser's voice; one reply at a time. */
function useReadAloud() {
  const [speaking, setSpeaking] = useState(false);
  const [supported, setSupported] = useState(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(() => setSupported(canSpeak()), []);
  useEffect(
    () => () => {
      if (utteranceRef.current && utteranceRef.current === activeUtterance && canSpeak()) {
        activeUtterance = null;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );
  const toggle = (text: string) => {
    if (!canSpeak()) return;
    if (speaking) {
      utteranceRef.current = null;
      activeUtterance = null;
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    // Chrome's voices go quiet partway through a long utterance without saying so (leaving the
    // button stuck on "Stop"), so the answer is read a few sentences at a time.
    const chunks = speechChunks(text);
    if (!chunks.length) return;
    const lang = navigator.language?.startsWith("en") ? navigator.language : "en-GB";
    const speakFrom = (index: number) => {
      const utterance = new SpeechSynthesisUtterance(chunks[index]);
      utterance.lang = lang;
      /** Still this reply's turn (not stopped, and no other reply started since)? */
      const mine = () => utteranceRef.current === utterance && activeUtterance === utterance;
      utterance.onend = () => {
        if (mine() && index + 1 < chunks.length) {
          speakFrom(index + 1);
          return;
        }
        if (utteranceRef.current === utterance) utteranceRef.current = null;
        setSpeaking(false);
      };
      utterance.onerror = () => {
        if (utteranceRef.current === utterance) utteranceRef.current = null;
        setSpeaking(false);
      };
      utteranceRef.current = utterance;
      activeUtterance = utterance;
      window.speechSynthesis.speak(utterance);
    };
    speakFrom(0);
    setSpeaking(true);
  };
  return { supported, speaking, toggle };
}

/** Markdown symbols read badly aloud: speak the words only. */
function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Source markers such as [1] or [2, 3] aren't read out.
    .replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, "")
    .replace(/[*_`#>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/ ([.,;:!?])/g, "$1")
    .trim();
}

/** Sentences gathered into pieces of up to ~200 characters, for reading aloud. */
function speechChunks(text: string): string[] {
  // A sentence ends at . ! or ? followed by a space, so "60.5 mm" stays whole.
  const sentences = text.split(/(?<=[.!?]["')\]]*)\s+/).map((sentence) => `${sentence} `);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > 200) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

export function AssistantReply({
  message,
  token,
  isLast,
  startedAt,
  onRetry,
  rating,
  onRate,
}: {
  message: Extract<ChatMessage, { role: "assistant" }>;
  token: string | null;
  isLast: boolean;
  startedAt: number | null;
  onRetry?: () => void;
  rating?: Rating;
  /** Absent for replies Weather Skills didn't write (local answers) or when the chat has ended. */
  onRate?: (rating: Rating) => Promise<boolean>;
}) {
  const working = !message.done;
  const now = useNow(working);
  const [copied, setCopied] = useState(false);
  const parts = useMemo(() => foldForDisplay(message.parts, message.done), [message.parts, message.done]);
  const lastPart = parts[parts.length - 1];
  const liveSteps = working && lastPart?.type === "steps";
  const elapsed = working && startedAt ? Math.max(0, Math.round((now - startedAt) / 1000)) : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(partsToPlainText(parts));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  const hasText = parts.some((part) => part.type === "text");
  const readAloud = useReadAloud();
  const [rateFailed, setRateFailed] = useState(false);
  const rateWith = async (value: Rating) => {
    if (!onRate || rating === value) return;
    setRateFailed(false);
    const ok = await onRate(value);
    if (!ok) setRateFailed(true);
  };

  return (
    <div className="ask-row ask-row-assistant" aria-busy={working}>
      <h3 className="ask-sr">Assistant said</h3>
      <div className="ask-agent" aria-hidden="true">
        <span className="ask-agent-avatar">
          <AssistantMark size={18} />
        </span>
        <span className="ask-agent-name">Weather Agent</span>
      </div>
      {parts.map((part, index) => renderPart(part, index, token, liveSteps && index === parts.length - 1))}

      {working && !liveSteps ? (
        <div className="ask-working">
          <Spinner />
          <span>{message.status ?? (message.parts.length ? "Still working…" : "Thinking…")}</span>
          {elapsed !== null && elapsed >= 3 ? <span className="ask-working-time">{formatDuration(elapsed)}</span> : null}
        </div>
      ) : null}
      {working && liveSteps && elapsed !== null && elapsed >= 3 ? (
        <p className="ask-working-note">
          {formatDuration(elapsed)}
          {elapsed > 45 ? " · charts and data downloads can take a few minutes" : ""}
        </p>
      ) : null}

      {message.error ? (
        <div className="ask-inline-error" role="note">
          <WarningIcon size={15} />
          <span>{message.error}</span>
        </div>
      ) : null}

      {message.done ? (
        <div className="ask-actions">
          {message.stopped ? <span className="ask-tag">Stopped</span> : null}
          {hasText ? (
            <button type="button" className="ask-icon-btn" onClick={copy} aria-label={copied ? "Copied" : "Copy answer"} title={copied ? "Copied" : "Copy"}>
              {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
            </button>
          ) : null}
          {hasText && readAloud.supported ? (
            <button
              type="button"
              className={`ask-icon-btn${readAloud.speaking ? " is-on" : ""}`}
              onClick={() => readAloud.toggle(speakable(partsToPlainText(parts)))}
              aria-label={readAloud.speaking ? "Stop reading" : "Read aloud"}
              title={readAloud.speaking ? "Stop reading" : "Read aloud"}
            >
              {readAloud.speaking ? <StopIcon size={12} /> : <SpeakerIcon size={15} />}
            </button>
          ) : null}
          {onRate && hasText ? (
            <>
              <button
                type="button"
                className={`ask-icon-btn ask-rate${rating === 1 ? " is-on" : ""}`}
                onClick={() => void rateWith(1)}
                aria-label="Good answer"
                aria-pressed={rating === 1}
                title="Good answer"
              >
                <ThumbUpIcon size={15} />
              </button>
              <button
                type="button"
                className={`ask-icon-btn ask-rate${rating === -1 ? " is-on" : ""}`}
                onClick={() => void rateWith(-1)}
                aria-label="Bad answer"
                aria-pressed={rating === -1}
                title="Bad answer"
              >
                <ThumbDownIcon size={15} />
              </button>
            </>
          ) : null}
          {isLast && onRetry ? (
            <button type="button" className="ask-icon-btn" onClick={onRetry} aria-label="Ask again" title="Ask again">
              <RetryIcon size={15} />
            </button>
          ) : null}
          {message.elapsed ? <span className="ask-meta">{formatDuration(message.elapsed)}</span> : null}
          {rateFailed ? (
            <span className="ask-meta ask-rate-error" role="status">
              Couldn&apos;t send your rating
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
