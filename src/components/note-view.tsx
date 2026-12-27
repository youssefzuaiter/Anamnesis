"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { DraftButton, DraftNotice } from "@/components/draft-notice";
import { PracticeCard } from "@/components/practice-card";
import { practiceDone } from "@/lib/guide";
import { parseDraft, sameFields, type DraftFields } from "@/lib/note-draft";
import { draftTime, dropDraft, hasUnkeptText, rawDraft, subscribeDrafts } from "@/lib/note-draft-store";
import { setNoteEditing } from "@/lib/note-editing";

/**
 * Reading is the default; editing is the deliberate act. The editor is only
 * mounted once you switch to it, so the rendered view costs nothing extra.
 */
export function NoteView({
  header,
  body,
  editor,
  draft,
  saved,
  practice = false,
}: {
  /** The title and its metadata, shown while reading; the editor has its
   *  own title field, so showing both would repeat it. */
  header?: ReactNode;
  /** The note's text, already rendered by the server (maths and code included),
   *  so the heavy renderers never ship to the browser. */
  body: ReactNode;
  editor: ReactNode;
  draft: { owner: string; noteId: string };
  /** The note as saved: a draft that says the same is not unsaved text. */
  saved: DraftFields;
  /** The guide's practice note opens ready to be typed in until its three things are done. */
  practice?: boolean;
}) {
  const [editing, setEditing] = useState(practice && !practiceDone(saved.content));
  const raw = useSyncExternalStore(
    subscribeDrafts,
    () => rawDraft(draft.owner, draft.noteId),
    () => null,
  );
  const unsaved = useMemo(() => {
    const found = parseDraft(raw);
    return found && !sameFields(found.fields, saved) ? found : null;
  }, [raw, saved]);

  // Tells the rail's link cards, which sit outside this component, so they do not
  // rewrite the saved text under an editor that still holds the old one.
  useEffect(() => {
    setNoteEditing(editing);
    return () => setNoteEditing(false);
  }, [editing]);

  if (editing) {
    return (
      <div className="flex flex-col gap-3">
        <div data-chrome className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              // Unsaved text is kept and offered while reading, so closing the editor only needs a question when it was not.
              if (!hasUnkeptText() || confirm("Leave the editor? Your unsaved text will be lost.")) setEditing(false);
            }}
            className="inline-flex min-h-9 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text-muted transition-colors hover:text-text"
          >
            Done
          </button>
        </div>
        {editor}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {practice && <PracticeCard text={saved.content} />}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">{header}</div>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="inline-flex min-h-9 shrink-0 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle print:hidden"
        >
          Edit
        </button>
      </div>

      {unsaved && (
        <DraftNotice
          label="Unsaved text"
          actions={
            <>
              <DraftButton onClick={() => setEditing(true)}>Continue editing</DraftButton>
              <DraftButton
                onClick={() => {
                  if (confirm("Discard your unsaved text? It cannot be brought back.")) dropDraft(draft.owner, draft.noteId);
                }}
              >
                Discard
              </DraftButton>
            </>
          }
        >
          You have changes to this note from {draftTime(unsaved.at)} that were not saved. They are only in this browser.
        </DraftNotice>
      )}

      {/* Marks what a selection may make a card from: the note's own text, not the title or the rail. */}
      <div data-note-body className="min-w-0">
        {body}
      </div>
    </div>
  );
}
