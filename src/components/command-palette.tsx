"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { resurfaceStateAction, startResurfaceAction, stopResurfaceAction } from "@/actions/note-resurface";
import { quickSearchAction } from "@/actions/search";
import { useMenuState } from "@/components/menu-provider";
import { ASSISTANT, NAV_GROUPS } from "@/components/nav-items";
import { navGroupsFor } from "@/lib/areas";
import type { SearchHit } from "@/repositories/search-repository";

type Command = {
  id: string;
  kind: SearchHit["kind"] | "action";
  title: string;
  detail: string | null;
  /** Where it goes. Null for the one command that acts on the open note instead. */
  href: string | null;
};

const NEW_NOTE: Command = { id: "new-note", kind: "action", title: "New note", detail: "Create", href: "/notes/new" };
/** Every page, whatever the menu shows: this is how a page that is not in it is reached. */
const PAGES = [...NAV_GROUPS.flatMap((group) => group.items), ASSISTANT];

// "course" and "goal" are part of Command["kind"] only because they share
// SearchHit's type with the semantic /search page — quickSearch itself never
// returns either, so these entries are dead in practice but keep the Record
// exhaustive.
const KIND_LABELS: Record<Command["kind"], string> = {
  action: "Go",
  note: "Note",
  task: "Task",
  event: "Event",
  project: "Project",
  course: "Course",
  goal: "Goal",
};

/** The note whose page is open, from the address. */
const openNote = (path: string) => /^\/notes\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(path)?.[1] ?? null;

const DEBOUNCE_MS = 150;
const MIN_QUERY = 2;

export function CommandPalette() {
  const router = useRouter();
  const { areas, hidden } = useMenuState();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const noteId = openNote(usePathname());
  // Whether the open note is on a schedule; null until the server has said, and for a page that is not one of the person's notes.
  const [comesBack, setComesBack] = useState<{ noteId: string; on: boolean } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  // Guards against a slow early request overwriting a newer one's results.
  const requestId = useRef(0);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setHits([]);
    setActive(0);
    setComesBack(null);
    setMessage(null);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((wasOpen) => !wasOpen);
        setMessage(null);
        setComesBack(null); // asked again on opening: the note may have been changed elsewhere since
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || !noteId) return;
    let stale = false;
    resurfaceStateAction(noteId)
      .then((result) => {
        if (!stale && result.success) setComesBack({ noteId, on: result.data.on });
      })
      .catch(() => {}); // the command is simply not offered; the note's own button still says what went wrong
    return () => {
      stale = true;
    };
  }, [open, noteId]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY) return;

    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      const response = await quickSearchAction(trimmed);
      if (id !== requestId.current) return;
      setHits(response.success ? response.data : []);
      setSearching(false);
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query]);

  // Resetting selection and clearing stale hits belongs to the input event, not
  // to an effect — React 19 flags synchronous setState inside effect bodies.
  function onQueryChange(value: string) {
    setQuery(value);
    setActive(0);
    setMessage(null);

    if (value.trim().length < MIN_QUERY) {
      requestId.current++;
      setHits([]);
      setSearching(false);
    } else {
      setSearching(true);
    }
  }

  const inMenu = navGroupsFor(areas).flatMap((group) => group.items);
  const navigation: Command[] = [
    NEW_NOTE,
    ...PAGES.map((page): Command => {
      const listed = page === ASSISTANT || (inMenu.includes(page) && !hidden.includes(page.href));
      return { id: page.href, kind: "action", title: page.label, detail: listed ? "Go to" : "not in your menu", href: page.href };
    }),
  ];
  // Last, because it arrives a moment after the palette opens and must not move what is already under the cursor.
  const actions: Command[] =
    comesBack && comesBack.noteId === noteId
      ? [...navigation, { id: "bring-back", kind: "action", title: comesBack.on ? "Stop bringing this back" : "Bring this back later", detail: "This note", href: null }]
      : navigation;
  const filteredNavigation = actions.filter((command) =>
    command.title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  const commands: Command[] = [
    ...hits.map((hit) => ({
      id: hit.id,
      kind: hit.kind,
      title: hit.title,
      detail: hit.detail,
      href: hit.href,
    })),
    ...filteredNavigation,
  ];

  // Results can shrink under the cursor between keystrokes.
  const activeIndex =
    commands.length === 0 ? 0 : Math.min(active, commands.length - 1);

  useEffect(() => {
    listRef.current
      ?.querySelector('[data-active="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  // A second press before the answer repeats the same request, which changes nothing: starting and stopping can both be done twice.
  async function toggleComesBack() {
    if (!comesBack) return;
    const { noteId: id, on } = comesBack;
    try {
      const result = await (on ? stopResurfaceAction(id) : startResurfaceAction(id));
      if (result.success) {
        setComesBack((now) => (now?.noteId === id ? { noteId: id, on: !on } : now));
        router.refresh();
      }
      setMessage(!result.success ? result.error.message : on ? "This note will not come back." : "This note comes back tomorrow.");
    } catch {
      setMessage("Could not reach the server. Try again.");
    }
  }

  function go(command: Command) {
    if (command.href === null) {
      void toggleComesBack();
      return;
    }
    close();
    router.push(command.href);
  }

  function onInputKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => (commands.length === 0 ? 0 : (i + 1) % commands.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) =>
        commands.length === 0 ? 0 : (i - 1 + commands.length) % commands.length,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      const command = commands[activeIndex];
      if (command) go(command);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-border-subtle bg-surface shadow-[var(--shadow)]"
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onInputKeyDown}
          placeholder="Search notes, tasks, events, projects…"
          aria-label="Search or jump to"
          className="w-full border-b border-border-subtle bg-transparent px-4 py-3.5 text-sm text-text placeholder:text-text-faint focus:outline-none"
        />

        <ul ref={listRef} className="max-h-80 overflow-y-auto py-1.5">
          {commands.length === 0 ? (
            <li className="px-4 py-6 text-center text-sm text-text-muted">
              {searching
                ? "Searching…"
                : query.trim().length < MIN_QUERY
                  ? "Type to search your workspace."
                  : `Nothing matched “${query.trim()}”.`}
            </li>
          ) : (
            commands.map((command, index) => (
              <li key={`${command.kind}-${command.id}`}>
                <button
                  type="button"
                  data-active={index === activeIndex}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => go(command)}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left transition-colors ${
                    index === activeIndex ? "bg-surface-subtle" : ""
                  }`}
                >
                  <span className="w-14 shrink-0 text-xs font-medium text-text-faint">
                    {command.href === null ? "Do" : KIND_LABELS[command.kind]}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-text">
                    {command.title}
                  </span>
                  {command.detail && (
                    <span className="max-w-40 shrink-0 truncate text-xs text-text-faint">
                      {command.detail}
                    </span>
                  )}
                </button>
              </li>
            ))
          )}
        </ul>
        <div role="status">{message && <p className="border-t border-border-subtle px-4 py-2.5 text-sm text-text">{message}</p>}</div>
      </div>
    </div>
  );
}
