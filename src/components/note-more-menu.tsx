"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/**
 * The note's occasional actions behind one button, so the page's top bar stays short. A disclosure, not an ARIA menu:
 * the items are ordinary links and a button, reached with Tab, and Escape or a click outside closes it.
 */
export function NoteMoreMenu({ children }: { children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative print:hidden">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle"
      >
        More
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m5 8 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div
          id={id}
          // A click on an item closes the menu; the items navigate or print, so nothing here needs it to stay open.
          onClick={() => setOpen(false)}
          className="absolute right-0 top-[calc(100%+0.375rem)] z-30 flex min-w-60 flex-col rounded-xl border border-border-subtle bg-surface p-1.5 shadow-card"
        >
          {children}
        </div>
      )}
    </div>
  );
}
