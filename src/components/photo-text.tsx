"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { readPhotoAction, savePhotoTextAction } from "@/actions/attachments";
import type { ApiResponse } from "@/lib/api-response";
import { MAX_READ_TEXT, type ReadState } from "@/lib/read-text";

const OFFLINE = "Could not reach the server. Try again.";
const SAYS: Record<Exclude<ReadState, "read">, string> = {
  reading: "Reading the text…",
  unread: "The text in this photo has not been read.",
  failed: "The text in this photo could not be read.",
  empty: "No text was found in this photo.",
};
const QUIET = "text-xs font-medium text-accent hover:underline disabled:opacity-60";

/** The words in one photo (ROADMAP item 87): what became of the reading, and the text itself to correct. */
export function PhotoText({ id, filename, state, text }: { id: string; filename: string; state: ReadState; text: string }) {
  const router = useRouter();
  const field = useId();
  const [draft, setDraft] = useState(text);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // The reading ends on the server after the upload was answered, so the page has to ask. The state stops being "reading" by itself.
  useEffect(() => {
    if (state !== "reading") return;
    const timer = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(timer);
  }, [state, router]);

  const run = (action: () => Promise<ApiResponse<null>>) =>
    startTransition(async () => {
      const answer = await action().catch(() => null);
      setProblem(answer?.success ? null : (answer?.error.message ?? OFFLINE));
      router.refresh();
    });

  return (
    <div className="mt-2 w-full border-t border-border-subtle pt-2">
      {state === "read" ? (
        <details>
          <summary className="cursor-pointer text-xs text-text-muted hover:text-text">Text in this photo</summary>
          <label htmlFor={field} className="sr-only">
            Words in {filename}
          </label>
          <textarea
            id={field}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MAX_READ_TEXT}
            rows={6}
            className="mt-2 w-full rounded-lg border border-control bg-surface px-3 py-2 text-sm text-text focus:border-accent focus:outline-none"
          />
          <p className="mt-1 text-xs text-text-muted">Search and the assistant use this text. Correct anything that was misread.</p>
          {draft !== text && (
            <button type="button" disabled={pending} onClick={() => run(() => savePhotoTextAction(id, draft))} className={`mt-1.5 ${QUIET}`}>
              {pending ? "Keeping…" : "Keep correction"}
            </button>
          )}
        </details>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p role="status" className="text-xs text-text-muted">
            {pending ? SAYS.reading : SAYS[state]}
          </p>
          {state !== "reading" && (
            <button type="button" disabled={pending} onClick={() => run(() => readPhotoAction(id))} className={QUIET}>
              {state === "unread" ? "Read the text" : "Read it again"}
            </button>
          )}
        </div>
      )}
      {problem && (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
