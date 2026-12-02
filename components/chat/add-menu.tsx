"use client";

import { useEffect, useRef, useState } from "react";

import { formatBytes } from "@/lib/chat/files";
import type { ChatAttachment } from "@/lib/chat/types";

import { CameraIcon, ChevronIcon, EyeIcon, GlobeIcon, HistoryIcon, MapIcon, PaperclipIcon, SearchIcon, WrenchIcon } from "./icons";

/**
 * The "+" menu of the question box, like ChatGPT's and Claude's: things to add to the question
 * (files, a photo, the map view, a file from earlier in the chat), quick switches, and a way into
 * the skills list. Keyboard: arrows, Home/End, Enter/Space, Escape.
 */

export type AddMenuProps = {
  onClose: (returnFocus: boolean) => void;
  blocked: boolean;
  /** Phones and tablets: offer the camera. */
  coarse: boolean;
  onUpload: () => void;
  onPhoto: () => void;
  /** The map view, when it can be added back to the question. */
  mapLabel: string | null;
  onIncludeMap: () => void;
  recentFiles: ChatAttachment[];
  onAttachRecent: (file: ChatAttachment) => void;
  webSearch: boolean;
  fileReading: boolean;
  onToggle: (key: "webSearch" | "fileReading") => void;
  toolCount: number | null;
  /** Opens the skills list, optionally filtered. */
  onOpenSkills: (filter: string) => void;
  /** Focus the first item (opened from the keyboard). */
  focusFirst: boolean;
};

function Item({
  icon,
  label,
  hint,
  onSelect,
  disabled,
  trailing,
  checked,
}: {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  onSelect: () => void;
  disabled?: boolean;
  trailing?: React.ReactNode;
  checked?: boolean;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      className="ask-add-item"
      onClick={onSelect}
      disabled={disabled}
    >
      <span className="ask-add-icon">{icon}</span>
      <span className="ask-add-text">
        <span className="ask-add-label">{label}</span>
        {hint ? <span className="ask-add-hint">{hint}</span> : null}
      </span>
      {checked !== undefined ? (
        <span className={`ask-add-switch${checked ? " is-on" : ""}`} aria-hidden="true">
          <span />
        </span>
      ) : (
        trailing
      )}
    </button>
  );
}

export default function AddMenu(props: AddMenuProps) {
  const { onClose, blocked, coarse, mapLabel, recentFiles, webSearch, fileReading, toolCount, focusFirst } = props;
  const menuRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");

  const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>(".ask-add-item:not(:disabled)") ?? []);

  useEffect(() => {
    if (focusFirst) items()[0]?.focus();
  }, [focusFirst]);

  // Close on a click outside (the "+" button toggles it itself).
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!menuRef.current?.contains(target) && !target.closest(".ask-add-trigger")) onClose(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [onClose]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      onClose(true);
      return;
    }
    if ((event.target as HTMLElement).tagName === "INPUT" && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % list.length;
    else if (event.key === "ArrowUp") next = index < 0 ? list.length - 1 : (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    if (next !== null && list.length) {
      event.preventDefault();
      list[next].focus();
    }
  };

  const act = (action: () => void) => () => {
    onClose(false);
    action();
  };

  return (
    <div className="ask-add-menu" ref={menuRef} role="menu" aria-label="Add to your question" onKeyDown={onKeyDown}>
      <div className="ask-add-group" role="group" aria-label="Add">
        <Item
          icon={<PaperclipIcon size={17} />}
          label="Upload files"
          hint="CSV, Excel, PDF, NetCDF, images · up to 4 MB"
          onSelect={act(props.onUpload)}
          disabled={blocked}
        />
        {coarse ? <Item icon={<CameraIcon size={17} />} label="Take a photo" hint="Of a rain gauge, a chart or a document" onSelect={act(props.onPhoto)} disabled={blocked} /> : null}
        {mapLabel ? (
          <Item icon={<MapIcon size={17} />} label="Include the map view" hint={mapLabel} onSelect={act(props.onIncludeMap)} disabled={blocked} />
        ) : null}
      </div>

      {recentFiles.length ? (
        <div className="ask-add-group" role="group" aria-label="Files from this chat">
          <p className="ask-add-heading">From this chat</p>
          {recentFiles.map((file) => (
            <Item
              key={file.path}
              icon={<HistoryIcon size={17} />}
              label={file.name}
              hint={`${formatBytes(file.size)} · attach again`}
              onSelect={act(() => props.onAttachRecent(file))}
              disabled={blocked}
            />
          ))}
        </div>
      ) : null}

      <div className="ask-add-group" role="group" aria-label="Settings">
        <Item
          icon={<GlobeIcon size={17} />}
          label="Web search"
          hint="Search the web for current information"
          checked={webSearch}
          onSelect={() => props.onToggle("webSearch")}
        />
        <Item
          icon={<EyeIcon size={17} />}
          label="File reading"
          hint="Let the agent read every file in this chat"
          checked={fileReading}
          onSelect={() => props.onToggle("fileReading")}
        />
        <Item
          icon={<WrenchIcon size={17} />}
          label="Skills"
          hint={toolCount === null ? "Choose what the agent may use" : `${toolCount} switched on`}
          onSelect={act(() => props.onOpenSkills(""))}
          trailing={<ChevronIcon size={14} className="ask-add-chevron" />}
        />
      </div>

      <label className="ask-add-search">
        <SearchIcon size={15} />
        <input
          type="search"
          value={search}
          placeholder="Search skills…"
          aria-label="Search skills"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && search.trim()) {
              event.preventDefault();
              onClose(false);
              props.onOpenSkills(search.trim());
            }
          }}
        />
      </label>
      {search.trim() ? (
        <button
          type="button"
          className="ask-add-item ask-add-go"
          role="menuitem"
          onClick={act(() => props.onOpenSkills(search.trim()))}
        >
          <span className="ask-add-icon">
            <WrenchIcon size={17} />
          </span>
          <span className="ask-add-text">
            <span className="ask-add-label">Find &ldquo;{search.trim()}&rdquo; in skills</span>
          </span>
        </button>
      ) : null}
      <p className="ask-add-note">You can also drop or paste files into the box.</p>
    </div>
  );
}
