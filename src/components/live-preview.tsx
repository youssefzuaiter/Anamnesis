"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
// The drawing arrives from an action, which brings no styles with it: a page that shows no saved note has none for maths.
import "katex/dist/katex.min.css";
import { previewNoteAction } from "@/actions/note-preview";
import { lineTops } from "@/components/text-box";
import {
  MAX_SPLIT,
  MIN_SPLIT,
  PREFS_KEY,
  clampSplit,
  interpolate,
  lineAt,
  lineStart,
  movedLine,
  nextProblem,
  nextView,
  outlineOf,
  parsePrefs,
  problemLabels,
  setTask,
  type EditorPrefs,
  type EditorView,
  type Problem,
} from "@/lib/live-preview";
import { MAX_NOTE_LENGTH } from "@/lib/see-also";

/** Typing has to stop for this long before the text is drawn again. */
const DRAW_AFTER_MS = 400;
/** The editor's own width that leaves both sides room to read. */
const WIDE = 640;

const PREFS_EVENT = "anamnesis-editor-view-change";
// Only used when storage is blocked: the choice then lasts for this page view.
let memoryPrefs: string | null = null;

function readPrefs(): string | null {
  try {
    return localStorage.getItem(PREFS_KEY);
  } catch {
    return memoryPrefs;
  }
}

function writePrefs(prefs: EditorPrefs) {
  memoryPrefs = JSON.stringify(prefs);
  try {
    localStorage.setItem(PREFS_KEY, memoryPrefs);
  } catch {
    // Kept in memory above.
  }
  window.dispatchEvent(new Event(PREFS_EVENT));
}

function subscribePrefs(listener: () => void) {
  window.addEventListener(PREFS_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(PREFS_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

const marksIn = (pane: HTMLElement, selector = "[data-line]") => [...pane.querySelectorAll<HTMLElement>(selector)];

const BUTTON =
  "min-h-11 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle";

type Drawn = { text: string; body: ReactNode; problems: Problem[] };

type Options = {
  field: RefObject<HTMLTextAreaElement | null>;
  content: string;
  caret: number;
  onText: (text: string) => void;
  onCaret: (at: number) => void;
  /** Opens with this view instead of the one last chosen, and changes nothing about that choice. */
  start?: EditorView;
};

/**
 * The note as it will read, beside its text (ROADMAP item 82). The server draws it with the reading view's own
 * renderer, and each part says which lines it came from: that is what tints the part being written, moves the two
 * sides together, and takes a press in the preview to its place in the text.
 */
export function useLivePreview({ field, content, caret, onText, onCaret, start }: Options) {
  const root = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const panes = useRef<HTMLDivElement>(null);
  const outlineBox = useRef<HTMLDivElement>(null);
  const outlineButton = useRef<HTMLButtonElement>(null);
  const outlineId = useId();

  const rawPrefs = useSyncExternalStore(subscribePrefs, readPrefs, () => null);
  const prefs = useMemo(() => parsePrefs(rawPrefs), [rawPrefs]);
  const [wide, setWide] = useState(false);
  const [chosen, setChosen] = useState<EditorView | null>(start ?? null);
  const [wantsFull, setWantsFull] = useState(false);
  const [dragged, setDragged] = useState<number | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);

  const wanted = chosen ?? (prefs.both ? "both" : "write");
  const view: EditorView = wanted === "both" && !wide ? "write" : wanted;
  const full = wantsFull && wide;
  const split = dragged ?? prefs.split;

  useLayoutEffect(() => {
    if (!root.current) return;
    const watch = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= WIDE));
    watch.observe(root.current);
    return () => watch.disconnect();
  }, []);

  function choose(next: EditorView) {
    setChosen(next);
    // Preview alone is for a moment, not how the editor should open next time.
    if (wide && next !== "read") writePrefs({ ...prefs, both: next === "both" });
  }

  // One drawing at a time: text typed while one is under way is drawn after it.
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [failed, setFailed] = useState<{ text: string; message: string } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const blank = content.trim() === "";
  // It would be refused, and saving says so: nothing is sent, and there is no second alert.
  const tooLong = content.length > MAX_NOTE_LENGTH;
  const due = view !== "write" && !blank && !tooLong && !drawing && drawn?.text !== content && failed?.text !== content;
  const first = drawn === null;
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(async () => {
      setDrawing(true);
      const answer = await previewNoteAction(content).catch(() => null);
      setDrawing(false);
      if (answer?.success) {
        setDrawn({ text: content, ...answer.data });
        setFailed(null);
      } else {
        setFailed({ text: content, message: answer?.error.message ?? "The preview could not be updated." });
      }
    }, first ? 0 : DRAW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [due, content, first]);

  const shown = blank ? null : drawn;
  /** A line of the text box as the preview numbers it, and the other way round. */
  const inPreview = useCallback((line: number) => (shown ? movedLine(content, shown.text, line) : line), [content, shown]);
  const inText = (line: number) => (shown ? movedLine(shown.text, content, line) : line);

  const line = inPreview(lineAt(content, caret));

  // A scroll that this code causes must not be followed as if a person had made it.
  const holding = useRef<ReturnType<typeof setTimeout> | null>(null);
  function hold() {
    if (holding.current) clearTimeout(holding.current);
    holding.current = setTimeout(() => (holding.current = null), 120);
  }

  // The boxes are the browser's between two answers; an answer has the last word.
  useLayoutEffect(() => {
    for (const box of pane.current?.querySelectorAll<HTMLInputElement>("input[data-task-line]") ?? []) box.checked = box.defaultChecked;
  }, [shown]);

  const tops = useRef<{ text: string; width: number; tops: number[] } | null>(null);
  function textTops(box: HTMLTextAreaElement): number[] {
    if (tops.current?.text !== box.value || tops.current.width !== box.clientWidth)
      tops.current = { text: box.value, width: box.clientWidth, tops: lineTops(box) };
    return tops.current.tops;
  }

  const [goal, setGoal] = useState<{ line: number } | null>(null);
  /** Puts the caret at the start of a line of the text, with the text box showing if it was not. */
  function goTo(target: number) {
    if (view === "read") setChosen(wide ? "both" : "write");
    setOutlineOpen(false);
    onCaret(lineStart(content, target));
    setGoal({ line: target });
  }
  // Before the effect below, which brings the preview along only while the text box has the focus.
  useLayoutEffect(() => {
    const box = field.current;
    if (!goal || !box) return;
    const at = lineStart(box.value, goal.line);
    hold();
    box.focus({ preventScroll: true });
    box.setSelectionRange(at, at);
    box.scrollTo({ top: (textTops(box)[goal.line - 1] ?? 0) - box.clientHeight / 3 });
    box.scrollIntoView({ block: "nearest" });
  }, [goal, field]);

  useLayoutEffect(() => {
    if (view !== "both" || !pane.current) return;
    // The innermost part that holds the caret's line: a list item, not its list.
    const part = marksIn(pane.current).findLast((el) => Number(el.dataset.line) <= line && line <= Number(el.dataset.end));
    if (!part) return;
    part.setAttribute("data-current", "");
    if (document.activeElement === field.current) {
      const box = pane.current.getBoundingClientRect();
      const at = part.getBoundingClientRect();
      if (at.bottom < box.top + 24 || at.top > box.bottom - 24) pane.current.scrollTop += at.top - box.top - box.height / 3;
    }
    return () => part.removeAttribute("data-current");
  }, [view, line, shown, field]);

  /** Keeps the same words level: near the top at the start of the note, near the bottom at its end. */
  function follow() {
    const box = field.current;
    const other = pane.current;
    if (holding.current || view !== "both" || !box || !other || !shown) return;
    const room = box.scrollHeight - box.clientHeight;
    if (room <= 0) return;
    const share = Math.min(1, Math.max(0, box.scrollTop / room));
    const at = interpolate(textTops(box).map((top, i) => [top, i + 1] as const), box.scrollTop + share * box.clientHeight);
    const zero = other.getBoundingClientRect().top - other.scrollTop;
    const places: [number, number][] = [[1, 0]];
    for (const part of marksIn(other, "[data-line]:not([data-line] *)")) {
      const { top, bottom } = part.getBoundingClientRect();
      places.push([Number(part.dataset.line), top - zero], [Number(part.dataset.end) + 1, bottom - zero]);
    }
    places.push([shown.text.split("\n").length + 1, other.scrollHeight]);
    other.scrollTop = interpolate(places, inPreview(Math.floor(at)) + (at % 1)) - share * other.clientHeight;
  }

  function goToHeading(target: number) {
    const heading = view === "read" && pane.current && marksIn(pane.current).find((el) => Number(el.dataset.line) === inPreview(target));
    if (!heading || !pane.current) return goTo(target);
    setOutlineOpen(false);
    pane.current.scrollTop += heading.getBoundingClientRect().top - pane.current.getBoundingClientRect().top - 16;
    pane.current.focus({ preventScroll: true });
  }

  // Setting a text box's value from code drops its caret and its scroll place, which a tick must not do.
  const kept = useRef<{ start: number; end: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const box = field.current;
    if (!kept.current || !box) return;
    const { start, end, top } = kept.current;
    kept.current = null;
    hold();
    box.setSelectionRange(start, end);
    box.scrollTo({ top });
  }, [content, field]);

  function pressed(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as Element;
    const box = target.closest<HTMLInputElement>("input[data-task-line]");
    if (box) {
      const next = shown && setTask(shown.text, content, Number(box.dataset.taskLine), box.checked);
      if (!next) return event.preventDefault();
      const text = field.current;
      if (text) kept.current = { start: text.selectionStart, end: text.selectionEnd, top: text.scrollTop };
      onText(next);
      return;
    }
    // A toggle opens, a link can be opened in a tab of its own, and words can be selected to copy.
    if (target.closest("summary") || (target.closest("a") && (event.metaKey || event.ctrlKey))) return;
    if (!window.getSelection()?.isCollapsed) return;
    const part = target.closest<HTMLElement>("[data-line]");
    if (part) goTo(inText(Number(part.dataset.line)));
  }

  const viewByKey = useRef(false);
  useLayoutEffect(() => {
    if (!viewByKey.current) return;
    viewByKey.current = false;
    (view === "read" ? pane : field).current?.focus({ preventScroll: true });
  }, [view, field]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || document.querySelector("dialog[open]")) return;
      // Another part of the page (the assistant) has keys of its own.
      if (event.target !== document.body && !root.current?.contains(event.target as Node)) return;
      if (event.key === "Escape" && (outlineOpen || full)) {
        event.preventDefault();
        if (!outlineOpen) return setWantsFull(false);
        setOutlineOpen(false);
        outlineButton.current?.focus();
        return;
      }
      // On a Mac, Ctrl+E is the text box's own "end of line".
      const command = event.metaKey || (event.ctrlKey && !/Mac|iP/.test(navigator.platform));
      if (!command || event.shiftKey || event.altKey || event.key.toLowerCase() !== "e") return;
      event.preventDefault();
      if (event.repeat) return;
      viewByKey.current = true;
      choose(nextView(view, wide));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (!outlineOpen) return;
    const outside = (event: globalThis.PointerEvent) => {
      if (!outlineBox.current?.contains(event.target as Node)) setOutlineOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [outlineOpen]);

  function drag(event: PointerEvent<HTMLDivElement>) {
    if (dragged === null || !panes.current) return;
    const { left, width } = panes.current.getBoundingClientRect();
    setDragged(clampSplit(((event.clientX - left) / width) * 100));
  }
  function drop() {
    if (dragged !== null) writePrefs({ ...prefs, split: dragged });
    setDragged(null);
  }

  const headings = outlineOpen ? outlineOf(content) : [];
  const labels = shown ? problemLabels(shown.problems) : [];
  const late = failed !== null && failed.text === content;
  const height = full ? "h-[calc(100dvh-19rem)] min-h-80" : "h-[60dvh] min-h-96";
  const paneLabel = "mb-1 flex min-h-5 justify-between gap-2 text-xs font-semibold text-text-muted";

  return {
    view,
    full,
    /** For the element that holds the whole editor. The page around it reads these to make room (see editor-page.ts and globals.css). */
    root: { ref: root, "data-editor": view, "data-editor-full": full ? "" : undefined },
    /** For the text box: beside the preview it has a height of its own, alone it keeps its rows. */
    fieldClass: view === "both" || full ? height : "",
    scrolled: follow,
    outline: (
      <div ref={outlineBox} className="relative">
        <button
          ref={outlineButton}
          type="button"
          aria-expanded={outlineOpen}
          aria-controls={outlineOpen ? outlineId : undefined}
          onClick={() => setOutlineOpen(!outlineOpen)}
          className={BUTTON}
        >
          Outline
        </button>
        {outlineOpen && (
          <nav
            id={outlineId}
            aria-label="Headings in this note"
            className="absolute left-0 top-full z-40 mt-1 max-h-80 w-72 max-w-[80vw] overflow-y-auto overscroll-contain rounded-xl border border-control bg-surface p-1.5 shadow-card"
          >
            {headings.map((heading) => (
              <button
                key={heading.line}
                type="button"
                onClick={() => goToHeading(heading.line)}
                style={{ paddingLeft: `${0.625 + (heading.level - 1) * 0.75}rem` }}
                className="block min-h-11 w-full rounded-lg py-1.5 pr-2.5 text-left text-sm font-medium text-text [overflow-wrap:anywhere] hover:bg-surface-subtle"
              >
                {heading.text}
              </button>
            ))}
            {headings.length === 0 && (
              <p className="px-2.5 py-2 text-sm text-text-muted">No headings yet. Start a line with # to make one.</p>
            )}
          </nav>
        )}
      </div>
    ),
    views: (
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="View" className="flex rounded-lg bg-surface-subtle p-0.5">
          {(wide ? (["write", "both", "read"] as const) : (["write", "read"] as const)).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => choose(option)}
              className={`min-h-10 rounded-md px-3 text-sm font-semibold transition-colors ${
                view === option ? "bg-accent-soft text-accent-ink ring-1 ring-inset ring-accent" : "text-text-muted hover:text-text"
              }`}
            >
              {{ write: "Write", both: "Side by side", read: "Preview" }[option]}
            </button>
          ))}
        </div>
        {wide && (
          <button type="button" onClick={() => setWantsFull(!full)} className={BUTTON}>
            {full ? "Leave full screen" : "Full screen"}
          </button>
        )}
      </div>
    ),
    /** Lays the text box and the preview out. The text box stays in the form, hidden, while only the preview is read. */
    lay: (text: ReactNode) => (
      <div>
        <div
          ref={panes}
          className={view === "both" ? "grid" : undefined}
          style={view === "both" ? { gridTemplateColumns: `minmax(0, ${split}fr) 1.25rem minmax(0, ${100 - split}fr)` } : undefined}
        >
          <div key="text" hidden={view === "read"}>
            {view === "both" && (
              <p className={paneLabel}>
                <span>Text</span>
                <span className="font-medium text-text-faint">{blank ? 0 : content.trim().split(/\s+/).length} words</span>
              </p>
            )}
            {text}
          </div>
          {view === "both" && (
            <div
              key="divider"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Width of the text"
              aria-valuemin={MIN_SPLIT}
              aria-valuemax={MAX_SPLIT}
              aria-valuenow={split}
              onPointerDown={(event) => {
                event.preventDefault();
                event.currentTarget.setPointerCapture(event.pointerId);
                setDragged(split);
              }}
              onPointerMove={drag}
              onPointerUp={drop}
              onPointerCancel={drop}
              onKeyDown={(event) => {
                const step = { ArrowLeft: -5, ArrowRight: 5 }[event.key];
                if (!step) return;
                event.preventDefault();
                writePrefs({ ...prefs, split: clampSplit(split + step) });
              }}
              className="group mt-6 grid cursor-col-resize touch-none place-items-center rounded-lg"
            >
              <span className="h-14 w-1 rounded-full bg-border-strong transition-colors group-hover:bg-accent group-focus-visible:bg-accent" />
            </div>
          )}
          {view !== "write" && (
            <div key="preview" className="flex min-w-0 flex-col">
              <p className={paneLabel}>
                <span>Preview</span>
                <span className="font-medium text-text-faint">{blank || late || tooLong ? "" : shown?.text === content ? "Up to date" : "Updating…"}</span>
              </p>
              <div className={view === "both" ? "relative min-h-0 flex-1" : `relative ${height}`}>
                <div
                  ref={pane}
                  data-preview={view}
                  role="region"
                  aria-label="Preview"
                  tabIndex={0}
                  onClick={pressed}
                  // Leaving an unsaved note takes a deliberate press: a plain one on a link goes to its text instead.
                  onClickCapture={(event) => {
                    if ((event.target as Element).closest("a") && !event.metaKey && !event.ctrlKey) event.preventDefault();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
                  }}
                  className="absolute inset-0 overflow-y-auto rounded-lg border border-border-subtle bg-surface px-4 py-3"
                >
                  {shown?.body ?? (
                    <p className="text-sm text-text-muted">{blank ? "What you write shows here as it will read." : late || tooLong ? "" : "Drawing the preview…"}</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
        {view !== "write" && (
          <div className="mt-2 flex min-h-11 flex-wrap items-center gap-2 text-[13px]">
            {tooLong ? (
              <p className="text-text-muted">Too long to preview. The preview comes back when the text is shorter.</p>
            ) : late ? (
              <>
                <p role="alert" className="text-danger">
                  {failed.message}
                </p>
                <button type="button" onClick={() => setFailed(null)} className={BUTTON}>
                  Try again
                </button>
              </>
            ) : (
              <div role="status" className="flex flex-wrap items-center gap-2">
                {labels.map(({ kind, label }) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => shown && goTo(inText(nextProblem(shown.problems, kind, line)))}
                    className="min-h-11 rounded-lg bg-warn-soft px-3.5 text-left font-semibold text-warn [overflow-wrap:anywhere] hover:underline"
                  >
                    {label}
                  </button>
                ))}
                {shown && labels.length === 0 && <span className="text-text-muted">No problems found in this note.</span>}
              </div>
            )}
          </div>
        )}
      </div>
    ),
  };
}
