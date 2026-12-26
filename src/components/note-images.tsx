"use client";

import { useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from "react";
import { uploadNoteImageAction } from "@/actions/attachments";
import { IMAGE_TYPES, NOT_AN_IMAGE, imageProblem, insertAfterUpload, takesFiles } from "@/lib/note-images";

/** One paste or drop adds at most this many, so a folder let go over the note by accident is not all stored. */
const MOST = 10;
const FAILED = "The image could not be added. Check your connection and try again.";
const UNSAVED = "Create the note first, then add images to it: an image is stored with its note.";

type Options = {
  field: RefObject<HTMLTextAreaElement | null>;
  /** Null while the note has not been created. */
  noteId: string | null;
  /** Where the button's images go: the caret, or the end of a note nobody has clicked into. */
  caretForButton: () => number;
  /** `caret` is null when the person has moved on to another field, whose focus is theirs. */
  onInsert: (text: string, caret: number | null) => void;
};

/**
 * Images pasted or dropped into the note's text box, or picked with the button (a phone has neither). Each is stored as an
 * attachment of the note, then its Markdown is written where it was put; typing goes on meanwhile.
 */
export function useNoteImages({ field, noteId, caretForButton, onInsert }: Options) {
  const [busy, setBusy] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  async function add(files: File[], at: number) {
    const box = field.current;
    if (!box || files.length === 0) return;
    if (noteId === null) return setProblem(UNSAVED);
    const before = box.value;
    const problems = new Set<string>();
    const good: File[] = [];
    for (const file of files) {
      const why = imageProblem(file);
      if (why) problems.add(why);
      else if (good.length < MOST) good.push(file);
      else problems.add(`Only the first ${MOST} images were added.`);
    }
    const written: string[] = [];
    setProblem(null);
    setBusy((n) => n + good.length);
    for (const file of good) {
      const form = new FormData();
      form.set("file", file);
      const answer = await uploadNoteImageAction(noteId, form).catch(() => null);
      if (answer?.success) written.push(answer.data.markdown);
      else problems.add(answer?.error.message ?? FAILED);
      setBusy((n) => n - 1);
    }
    setProblem(problems.size > 0 ? [...problems].join(" ") : null);

    const now = field.current; // gone if the editor was closed: the images are then under Files
    if (!now || written.length === 0) return;
    const put = insertAfterUpload({ before, at, now: now.value, caret: now.selectionEnd, markdown: written.join("\n\n") });
    const elsewhere = document.activeElement !== now && document.activeElement?.matches("input:not([type=file]), textarea, select");
    onInsert(put.text, elsewhere ? null : put.caret);
  }

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

  return {
    /** For the text box. */
    handlers: {
      onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
        const files = [...event.clipboardData.files];
        if (!takesFiles(files, event.clipboardData.getData("text/plain"))) return;
        event.preventDefault();
        void add(files, event.currentTarget.selectionEnd);
      },
      onDragOver(event: DragEvent<HTMLTextAreaElement>) {
        if (!hasFiles(event)) return; // text dragged about is the browser's own business
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop(event: DragEvent<HTMLTextAreaElement>) {
        setOver(false);
        if (!hasFiles(event)) return;
        // Without this the browser leaves the page to show the file.
        event.preventDefault();
        const files = [...event.dataTransfer.files];
        if (files.length === 0) setProblem(NOT_AN_IMAGE);
        else void add(files, caretForButton());
      },
    },
    over,
    button: (
      <>
        <button
          type="button"
          onClick={() => (noteId === null ? setProblem(UNSAVED) : picker.current?.click())}
          className="min-h-11 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle"
        >
          Add image
        </button>
        {/* No name: it is not part of the note's form. */}
        <input
          ref={picker}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          multiple
          hidden
          aria-label="Images to add"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = ""; // so the same file can be picked again
            void add(files, caretForButton());
          }}
        />
      </>
    ),
    status: (
      <>
        <p role="status" className={busy > 0 ? "text-sm text-text-muted" : "sr-only"}>
          {busy > 0 ? (busy === 1 ? "Adding the image…" : `Adding ${busy} images…`) : ""}
        </p>
        {problem && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger">
            {problem}
          </p>
        )}
      </>
    ),
  };
}
