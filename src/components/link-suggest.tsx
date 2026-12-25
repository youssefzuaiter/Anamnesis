"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { suggestTitlesAction } from "@/actions/search";
import { completeLink, linkTrigger, matching, type LinkTitle } from "@/lib/link-suggest";

const SEARCH_AFTER_MS = 120;
const TALLEST = 264;
const GAP = 4;
/** Kept free above for the page's header and below for the phone's tab bar. */
const EDGE = 72;

type Options = {
  field: RefObject<HTMLTextAreaElement | null>;
  content: string;
  caret: number;
  /** The note being written; it is not offered to itself. */
  noteId: string | null;
  onPick: (text: string, caret: number) => void;
};

/**
 * Titles for a `[[link]]` being typed in the note's text box. The text box keeps the focus and hands its events here;
 * `menu` goes in a `relative` box that holds nothing but the text box. It opens for typing only, never because the
 * caret was moved through a link: the arrow keys would then stop moving the caret.
 */
export function useLinkSuggest({ field, content, caret, noteId, onPick }: Options) {
  const id = useId();
  const [typedAt, setTypedAt] = useState<number | null>(null);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [found, setFound] = useState<readonly LinkTitle[]>([]);
  const [active, setActive] = useState(0);
  const menuRef = useRef<HTMLUListElement>(null);

  const trigger = typedAt === caret ? linkTrigger(content, caret) : null;
  const from = trigger && trigger.from !== dismissedAt ? trigger.from : null;
  const query = from === null ? null : (trigger?.query ?? null);
  const notes = query === null ? [] : matching(found, query);
  const open = notes.length > 0;
  const index = Math.min(active, Math.max(0, notes.length - 1));
  const optionId = (note: LinkTitle) => `${id}-${note.id}`;

  useEffect(() => {
    if (query === null) return;
    let stale = false;
    const timer = setTimeout(async () => {
      // No connection or an ended session: the link can still be typed by hand, so nothing is said.
      const answer = await suggestTitlesAction(query, noteId).catch(() => null);
      if (!stale && answer?.success) setFound(answer.data);
    }, SEARCH_AFTER_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, noteId]);

  function position() {
    if (field.current && menuRef.current && from !== null) placeMenu(field.current, menuRef.current, from, caret);
  }
  useLayoutEffect(position);
  useLayoutEffect(() => {
    menuRef.current?.children[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  function pick(note: LinkTitle) {
    if (from === null) return;
    const result = completeLink(content, from, caret, note.title);
    setTypedAt(null);
    onPick(result.text, result.caret);
  }

  return {
    /** For the text box while the menu is open. */
    aria: open ? { "aria-controls": id, "aria-haspopup": "listbox" as const, "aria-activedescendant": optionId(notes[index]) } : null,
    typed(text: string, at: number) {
      setTypedAt(at);
      setActive(0);
      // A dismissal lasts only while that link is still being typed.
      if (linkTrigger(text, at)?.from !== dismissedAt) setDismissedAt(null);
    },
    left: () => setTypedAt(null),
    scrolled: position,
    keyDown(event: KeyboardEvent) {
      if (!open || event.nativeEvent.isComposing) return;
      if (event.key === "ArrowDown") setActive((index + 1) % notes.length);
      else if (event.key === "ArrowUp") setActive((index - 1 + notes.length) % notes.length);
      else if (event.key === "Enter" && !event.shiftKey) pick(notes[index]);
      else if (event.key === "Escape") setDismissedAt(from);
      else return;
      event.preventDefault();
    },
    menu: open && (
      <ul
        ref={menuRef}
        id={id}
        role="listbox"
        aria-label="Notes to link to"
        // A press anywhere in the list must not take the focus from the text box.
        onMouseDown={(event) => event.preventDefault()}
        className="absolute z-40 flex w-80 max-w-full flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-xl border border-control bg-surface p-1.5 shadow-card"
      >
        {notes.map((note, i) => (
          <li
            key={note.id}
            id={optionId(note)}
            role="option"
            aria-selected={i === index}
            onMouseMove={() => i !== index && setActive(i)}
            onClick={() => pick(note)}
            className={`flex min-h-11 flex-none cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium ${
              i === index ? "bg-accent-soft text-accent-ink" : "text-text"
            }`}
          >
            <span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">{note.title}</span>
            {note.locked && <span className="flex-none text-xs text-text-muted">Locked</span>}
          </li>
        ))}
      </ul>
    ),
  };
}

/** Puts the menu under the caret's line, or over it when there is more room there. */
function placeMenu(field: HTMLTextAreaElement, menu: HTMLElement, from: number, caret: number) {
  const { x } = pointIn(field, from);
  const { y, line } = pointIn(field, caret);
  const top = field.getBoundingClientRect().top + y;
  // The visual viewport is what a phone's keyboard leaves.
  const screen = window.visualViewport;
  const bottom = screen ? screen.offsetTop + screen.height : window.innerHeight;
  const below = bottom - EDGE - (top + line);
  const above = top - (screen?.offsetTop ?? 0) - EDGE;
  const over = below < Math.min(menu.scrollHeight, TALLEST) && above > below;

  menu.style.maxHeight = `${Math.max(100, Math.min(TALLEST, (over ? above : below) - GAP))}px`;
  menu.style.left = `${Math.max(0, Math.min(x, field.offsetWidth - menu.offsetWidth))}px`;
  menu.style.top = over ? `${y - menu.offsetHeight - GAP}px` : `${y + line + GAP}px`;
}

const COPIED = ["font", "letterSpacing", "tabSize", "textIndent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft"] as const;

/** Where the character at `index` is drawn, from the text box's own corner. A text box does not say, so a copy of it is measured. */
function pointIn(field: HTMLTextAreaElement, index: number): { x: number; y: number; line: number } {
  const style = getComputedStyle(field);
  const copy = document.createElement("div");
  for (const name of COPIED) copy.style[name] = style[name];
  Object.assign(copy.style, {
    position: "absolute",
    visibility: "hidden",
    top: "0",
    left: "0",
    boxSizing: "border-box",
    width: `${field.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  copy.append(field.value.slice(0, index), mark);
  document.body.append(copy);
  const point = {
    x: mark.offsetLeft + field.clientLeft,
    y: mark.offsetTop + field.clientTop - field.scrollTop,
    line: mark.offsetHeight,
  };
  copy.remove();
  return point;
}
