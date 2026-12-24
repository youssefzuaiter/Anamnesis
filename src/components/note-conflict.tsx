import { useEffect, useRef } from "react";
import { DraftButton, DraftNotice } from "@/components/draft-notice";
import type { DraftFields } from "@/lib/note-draft";

/**
 * The note was saved somewhere else since this text was begun (ROADMAP item 78). It shows that version and asks which
 * one to keep; the form below still holds the person's own text, and nothing has been written.
 */
export function NoteConflict({
  refusal,
  newer,
  changed,
  saving,
  onSaveMine,
  onUseNewer,
}: {
  /** The refused save, a new object each time; null when an older draft was opened and no save was tried yet. */
  refusal: object | null;
  newer: DraftFields;
  changed: string[];
  saving: boolean;
  onSaveMine: () => void;
  onUseNewer: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Save is at the bottom of a long form and this is at the top.
  useEffect(() => {
    if (refusal) box.current?.querySelector("section")?.focus();
  }, [refusal]);

  const inHistory = changed.includes("title") || changed.includes("text");
  return (
    <div ref={box}>
      <DraftNotice
        label="Changed somewhere else"
        focusable
        actions={
          <>
            <DraftButton onClick={onSaveMine} disabled={saving}>
              Save mine instead
            </DraftButton>
            <DraftButton onClick={onUseNewer} disabled={saving}>
              Use the newer version
            </DraftButton>
          </>
        }
        details={
          changed.includes("text") && (
            <details open>
              <summary className="cursor-pointer py-1 font-semibold">The newer version</summary>
              <pre
                tabIndex={0}
                aria-label="Text of the newer version"
                className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border-subtle bg-surface p-3 font-mono text-[13px] leading-relaxed text-text"
              >
                {newer.content || "(empty)"}
              </pre>
            </details>
          )
        }
      >
        <strong>This note was changed somewhere else</strong> after you began this text.{refusal && " Nothing was saved."} Different from yours:{" "}
        {changed.join(", ") || "nothing"}.{" "}
        {inHistory
          ? "If you save yours, the newer title and text stay in History."
          : "If you save yours, it replaces them; History keeps only the title and text."}
      </DraftNotice>
    </div>
  );
}
