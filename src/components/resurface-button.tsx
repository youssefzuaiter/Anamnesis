"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { startResurfaceAction, stopResurfaceAction } from "@/actions/note-resurface";

/** On a note's page: ask to be shown it again on a widening schedule (a day, three, a week...), or stop. */
export function ResurfaceButton({ noteId, on, when }: { noteId: string; on: boolean; when: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  async function toggle() {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    try {
      const result = await (on ? stopResurfaceAction(noteId) : startResurfaceAction(noteId));
      if (result.success) router.refresh();
      else setError(result.error.message);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      busy.current = false;
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={toggle}
        aria-pressed={on}
        className="inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text hover:bg-surface-subtle sm:min-h-9"
      >
        {on ? "Stop bringing this back" : "Bring this back later"}
      </button>
      {on && when && <span className="text-[13px] text-text-faint">Next: {when}</span>}
      <span role="status" aria-live="polite">{error && <span className="text-sm text-danger">{error}</span>}</span>
    </span>
  );
}
