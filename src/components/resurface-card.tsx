"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { markSeenAction, snoozeResurfaceAction } from "@/actions/note-resurface";
import { LADDER_DAYS, advanceStep } from "@/lib/note-resurface";

export type DueItem = { noteId: string; title: string; locked: boolean; step: number };

const BTN = "inline-flex min-h-11 items-center rounded-lg border border-border-strong bg-surface px-3 text-sm font-semibold text-text hover:bg-surface-subtle disabled:opacity-60 sm:min-h-9";

/** The notes the person asked to be shown again whose day has come. Each row has Got it (the next, wider gap), Tomorrow, and a link to the note. */
export function ResurfaceCard({ items, more }: { items: DueItem[]; more: number }) {
  const router = useRouter();
  const [gone, setGone] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  async function act(item: DueItem, call: () => ReturnType<typeof markSeenAction>, message: string) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const result = await call();
      if (result.success) {
        setGone((current) => ({ ...current, [item.noteId]: message }));
        router.refresh();
      } else setError(result.error.message);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      busy.current = false;
    }
  }

  return (
    <section aria-labelledby="resurface-title" className="mb-6 rounded-xl border border-accent/40 bg-accent-soft shadow-card">
      <div className="flex items-center gap-2.5 px-5 pb-2 pt-4">
        <span aria-hidden="true" className="inline-flex size-6 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">↺</span>
        <h2 id="resurface-title" className="text-base font-bold text-accent-ink">
          Coming back today
        </h2>
      </div>
      <ul>
        {items.map((item) => {
          const next = LADDER_DAYS[advanceStep(item.step)];
          return (
            <li key={item.noteId} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-accent/25 px-5 py-3">
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <Link href={`/notes/${item.noteId}`} className="block break-words text-sm sm:truncate font-semibold text-text hover:underline">
                  {item.title}
                </Link>
                <p className="text-[13px] text-text-muted">{gone[item.noteId] ?? (item.locked ? "Locked note" : `You asked to see this again. Got it moves it ${next} ${next === 1 ? "day" : "days"} out.`)}</p>
              </div>
              {gone[item.noteId] === undefined && (
                <div className="flex gap-2">
                  <button type="button" className={BTN} onClick={() => act(item, () => markSeenAction(item.noteId), `Got it. Back in ${next} ${next === 1 ? "day" : "days"}.`)}>
                    Got it
                  </button>
                  <button type="button" className={BTN} onClick={() => act(item, () => snoozeResurfaceAction(item.noteId), "Back tomorrow.")}>
                    Tomorrow
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="border-t border-accent/25 px-5 py-3 text-[13px] text-text-muted">{more} more {more === 1 ? "note" : "notes"} due after these.</p>}
      <div role="status" aria-live="polite">{error && <p className="px-5 pb-3 text-sm text-danger">{error}</p>}</div>
    </section>
  );
}
