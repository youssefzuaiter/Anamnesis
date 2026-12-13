"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type AroundTab = {
  id: string;
  label: string;
  /** A number shown beside the label, for what the tab holds. */
  count?: number;
  /** A short phrase for something waiting in the tab ("2 to review"): drawn as a dot, spoken in full. */
  flag?: string | null;
  content: ReactNode;
};

/**
 * Everything that is about a note but not part of it, one panel at a time. Every panel stays mounted and only
 * the others are hidden, so a summary that is still being written, or a half-typed field, survives a switch of tab.
 */
export function NoteAround({ label, tabs }: { label: string; tabs: AroundTab[] }) {
  const base = useId();
  const [active, setActive] = useState(tabs[0]?.id ?? "");
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  function pick(id: string, focus: boolean) {
    setActive(id);
    if (focus) buttons.current[id]?.focus();
  }

  function onKeyDown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const target =
      event.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (target === null) return;
    event.preventDefault();
    pick(tabs[target].id, true);
  }

  return (
    <div>
      <div
        role="tablist"
        aria-label={label}
        className="flex flex-wrap gap-2"
      >
        {tabs.map((tab, index) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              ref={(element) => {
                buttons.current[tab.id] = element;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${base}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => pick(tab.id, false)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-colors ${
                selected
                  ? "border-accent bg-accent-soft text-accent-ink"
                  : "border-control bg-surface text-text hover:bg-surface-subtle"
              }`}
            >
              {tab.label}
              {tab.count !== undefined && (
                <span className="rounded-full bg-surface-subtle px-2 text-xs font-bold tabular-nums text-text-muted">
                  {tab.count}
                </span>
              )}
              {tab.flag && (
                <>
                  <span aria-hidden="true" className="size-2 rounded-full bg-accent" />
                  <span className="sr-only">{tab.flag}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${base}-panel-${tab.id}`}
          aria-labelledby={`${base}-tab-${tab.id}`}
          hidden={tab.id !== active}
          className="mt-3 flex flex-col gap-3 rounded-2xl border border-border-subtle bg-surface-subtle/50 p-3 sm:p-4"
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
