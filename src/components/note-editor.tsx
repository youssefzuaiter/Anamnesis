"use client";

import { useActionState, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useFormStatus } from "react-dom";
import type { ApiResponse } from "@/lib/api-response";
import type { ProjectOption } from "@/lib/domain";
import {
  BLANK_TEMPLATE_ID,
  NOTE_TEMPLATES,
  applyTemplate,
  getTemplate,
  planTemplateChange,
  type TemplateFields,
} from "@/lib/note-templates";
import { ProjectSelect } from "@/components/project-select";
import { CourseSelect, type CourseOption } from "@/components/course-select";
import { TemplatePicker } from "@/components/template-picker";
import { BlockMenu, optionId } from "@/components/block-menu";
import { TableEditor } from "@/components/table-editor";
import { filterBlocks, insertBlock, slashTrigger, type Block } from "@/lib/editor-blocks";
import { useLinkSuggest } from "@/components/link-suggest";
import { useLivePreview } from "@/components/live-preview";
import { PracticeCard } from "@/components/practice-card";
import { useNoteImages } from "@/components/note-images";
import { DraftButton, DraftNotice } from "@/components/draft-notice";
import { NoteConflict } from "@/components/note-conflict";
import { changedFields, fieldsOf, fingerprint, newPlace, sameFields, type DraftFields } from "@/lib/note-draft";
import {
  draftTime,
  dropDraft,
  forgetDrafts,
  keepDraft,
  loadDraft,
  newestNewPlace,
  openDrafts,
  setUnkeptText,
  subscribeDrafts,
} from "@/lib/note-draft-store";
import { findTableAt, newTable, serializeTable, type MdTable } from "@/lib/md-table";

type EditorAction<T> = (
  prevState: ApiResponse<T> | null,
  formData: FormData,
) => Promise<ApiResponse<T>>;

type NoteEditorProps<T> = {
  /** The guide's practice note: its three things to try show above the text, and the preview is open. */
  practice?: boolean;
  action: EditorAction<T>;
  submitLabel: string;
  projects: ProjectOption[];
  courses: CourseOption[];
  initial?: {
    title: string;
    content: string;
    tags: string[];
    isFavorite: boolean;
    projectId: string | null;
    courseId: string | null;
  };
  /** Only the create form passes this; editing an existing note has no templates. */
  templatePicker?: { initialTemplateId: string };
  onDelete?: () => Promise<void>;
  /** Whose unsaved text this is, and which note it belongs to (null: one not created yet). */
  draft: { owner: string; noteId: string | null };
};

/** Typing has to stop for this long before the text is kept, so a long note is not written out on every key. */
const KEEP_AFTER_MS = 500;

const EMPTY: DraftFields = { title: "", content: "", tags: "", isFavorite: false, projectId: null, courseId: null };

/** Not `crypto.randomUUID`, which only exists on https and localhost. */
function uniquePlace(): string {
  if (typeof window === "undefined") return "";
  return newPlace([...crypto.getRandomValues(new Uint32Array(3))].map((part) => part.toString(36)).join(""));
}

function SaveButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "Saving…" : label}
    </button>
  );
}

function DeleteButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(event) => {
        if (!confirm("Delete this note? It will stop appearing in search.")) {
          event.preventDefault();
        }
      }}
      className="rounded-lg px-3 py-2 text-sm text-text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-60"
    >
      {pending ? "Deleting…" : "Delete"}
    </button>
  );
}

export function NoteEditor<T>({
  action,
  submitLabel,
  initial,
  projects,
  courses,
  templatePicker,
  onDelete,
  draft,
  practice = false,
}: NoteEditorProps<T>) {
  const [state, formAction, saving] = useActionState(action, null);

  // The saved note as this editor last knew it. An existing note's editor is only ever mounted by a click, so its
  // draft can be read on the first render; a new note's page comes from the server, so there it is offered instead.
  const [baseline, setBaseline] = useState<DraftFields>(() => (initial ? fieldsOf(initial) : EMPTY));
  const [opened] = useState(() => {
    const found = draft.noteId === null ? null : loadDraft(draft.owner, draft.noteId);
    return found && !sameFields(found.fields, baseline) ? found : null;
  });
  const start = opened?.fields ?? baseline;
  const [base, setBase] = useState(() => opened?.base ?? fingerprint(baseline));
  const [restored, setRestored] = useState(() =>
    opened ? { at: opened.at, stale: opened.base !== fingerprint(baseline) } : null,
  );
  const [draftPlace, setDraftPlace] = useState(() => draft.noteId ?? uniquePlace());
  const [isFavorite, setIsFavorite] = useState(start.isFavorite);
  // The two selects are uncontrolled: React resets them to their default when a form action ends, and it ignores a
  // changed default until they are mounted again, so `epoch` is their key.
  const [picks, setPicks] = useState({ projectId: start.projectId, courseId: start.courseId });
  const [epoch, setEpoch] = useState(0);

  // Controlled, because a template pick writes into these fields. React 19
  // resets uncontrolled fields to their defaultValue when a form action ends,
  // which would drop what a pick wrote if a save came back with an error.
  const [title, setTitle] = useState(start.title);
  const [content, setContent] = useState(start.content);
  const [tags, setTags] = useState(start.tags);
  const [templateId, setTemplateId] = useState(
    templatePicker?.initialTemplateId ?? BLANK_TEMPLATE_ID,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const current = { templateId, title, content, tags };

  const fields: DraftFields = { title, content, tags, isFavorite, ...picks };
  const dirty = !sameFields(fields, baseline);
  const [sent, setSent] = useState<DraftFields | null>(null);
  const [keptIt, setKeptIt] = useState(true);
  const [answered, setAnswered] = useState(state);

  // A save has been answered. What was sent is now the saved note; anything typed while it was under way is still unsaved.
  if (state !== answered) {
    setAnswered(state);
    setEpoch(epoch + 1);
    setSent(null);
    if (state?.success && sent) {
      setBaseline(sent);
      setBase(fingerprint(sent));
      setRestored(null);
    }
  }

  // The version that is saved now, when it is not the one this text was typed over: found when a draft was opened, or
  // when the server refused a save (its answer brings the page's new `initial` with it).
  const refusal = state !== null && !state.success && state.error.code === "CONFLICT" ? state : null;
  const newest = initial ? fieldsOf(initial) : null;
  const newer = newest && (refusal || restored?.stale) && fingerprint(newest) !== base ? newest : null;
  const form = useRef<HTMLFormElement>(null);
  const baseField = useRef<HTMLInputElement>(null);

  /** Saves over the version on screen, and only that one: if another has arrived since, the server asks again. */
  function saveMine() {
    if (!newer || !baseField.current) return;
    baseField.current.value = fingerprint(newer);
    form.current?.requestSubmit();
    baseField.current.value = base;
  }

  function takeNewer() {
    if (!newer || (dirty && !confirm("Use the newer version? What you typed here is discarded and cannot be brought back."))) return;
    setBaseline(newer);
    setBase(fingerprint(newer));
    setRestored(null);
    show(newer);
    contentRef.current?.focus();
  }

  const latest = useRef({ fields, dirty, base, place: draftPlace, creating: false });
  useLayoutEffect(() => {
    latest.current = { fields, dirty, base, place: draftPlace, creating: draft.noteId === null && sent !== null };
  });

  // Only a draft this editor wrote or restored is its to remove: another tab may be typing in the same note.
  const owns = useRef(opened !== null);
  const keep = useCallback((): boolean => {
    const now = latest.current;
    const blank = draft.noteId === null && now.fields.title.trim() === "" && now.fields.content.trim() === "";
    if (now.dirty && !blank) {
      owns.current = true;
      return keepDraft(draft.owner, now.place, { fields: now.fields, base: now.base, at: Date.now() });
    }
    if (owns.current) dropDraft(draft.owner, now.place);
    return true;
  }, [draft.owner, draft.noteId]);

  useEffect(() => {
    openDrafts(latest.current.place);
    // The last moments of a page: a phone may never send anything later than "hidden".
    const leaving = () => {
      if (document.visibilityState === "hidden") keep();
    };
    window.addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", leaving);
    return () => {
      window.removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", leaving);
      // A new note that was created took the page to itself; its draft has become the note.
      if (latest.current.creating && window.location.pathname !== "/notes/new") dropDraft(draft.owner, latest.current.place);
      else keep();
      setUnkeptText(false);
    };
  }, [keep, draft.owner]);

  const { projectId, courseId } = picks;
  useEffect(() => {
    const timer = setTimeout(() => setKeptIt(keep()), KEEP_AFTER_MS);
    return () => clearTimeout(timer);
  }, [keep, title, content, tags, isFavorite, projectId, courseId, baseline, draftPlace]);

  // Only when the browser would not keep the text is leaving a loss worth stopping for.
  const atRisk = dirty && !keptIt;
  useEffect(() => {
    setUnkeptText(atRisk);
    if (!atRisk) return;
    const stop = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [atRisk]);

  const offeredPlace = useSyncExternalStore(
    subscribeDrafts,
    () => (draft.noteId === null ? newestNewPlace(draft.owner, draftPlace) : null),
    () => null,
  );
  // Hidden once this page has text of its own: the older one stays kept and is offered next time.
  const offer = offeredPlace !== null && !dirty && restored === null ? loadDraft(draft.owner, offeredPlace) : null;

  function show(next: DraftFields) {
    setTitle(next.title);
    setContent(next.content);
    setTags(next.tags);
    setIsFavorite(next.isFavorite);
    setPicks({ projectId: next.projectId, courseId: next.courseId });
    setEpoch(epoch + 1);
  }

  function continueOffered() {
    if (!offer || offeredPlace === null) return;
    owns.current = true;
    setDraftPlace(offeredPlace);
    setRestored({ at: offer.at, stale: false });
    show(offer.fields);
    contentRef.current?.focus();
  }

  function discardOffered() {
    if (offeredPlace === null || !confirm("Discard this unfinished note? It cannot be brought back.")) return;
    dropDraft(draft.owner, offeredPlace);
    contentRef.current?.focus();
  }

  function discardRestored() {
    if (!confirm("Discard your unsaved text? It cannot be brought back.")) return;
    setRestored(null);
    setBase(fingerprint(baseline));
    show(baseline);
    contentRef.current?.focus();
  }

  // The block menu ("/" on an empty line, or the Insert block button) and the table
  // editor. Everything they do is edit the text above; nothing else is stored.
  const menuId = useId();
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [button, setButton] = useState<{ query: string; at: number } | null>(null);
  const [tableDialog, setTableDialog] = useState<{
    mode: "insert" | "edit";
    from: number;
    to: number;
    table: MdTable;
  } | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number; n: number } | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  // A text box nobody has clicked into reports its caret at 0, the top of the note.
  const caretPlaced = useRef(false);

  const trigger = slashTrigger(content, caret);
  const slashBlocks = trigger ? filterBlocks(trigger.query) : [];
  const slashOpen =
    button === null && trigger !== null && trigger.from !== dismissedAt && slashBlocks.length > 0;
  const buttonBlocks = button ? filterBlocks(button.query) : [];
  const menuBlocks = button ? buttonBlocks : slashOpen ? slashBlocks : [];
  const activeIndex = Math.min(active, Math.max(0, menuBlocks.length - 1));
  const activeBlock = menuBlocks[activeIndex] as Block | undefined;
  const inTable = findTableAt(content, caret);

  // The selection is set after React has written the new text into the field, in
  // a layout effect: a caret restored in a later frame is overwritten by keystrokes.
  useLayoutEffect(() => {
    if (!selection) return;
    const field = contentRef.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(selection.start, selection.end);
  }, [selection]);

  function place(text: string, start: number, end: number) {
    setContent(text);
    setCaret(end);
    setActive(0);
    setButton(null);
    setDismissedAt(null);
    setSelection((prev) => ({ start, end, n: (prev?.n ?? 0) + 1 }));
  }

  const links = useLinkSuggest({
    field: contentRef,
    content,
    caret,
    noteId: draft.noteId,
    onPick: (text, at) => place(text, at, at),
  });

  /** Where a button's insertion goes: the caret, or the end of a note nobody has clicked into. */
  const buttonPlace = () => (caretPlaced.current ? (contentRef.current?.selectionEnd ?? content.length) : content.length);

  const images = useNoteImages({
    field: contentRef,
    noteId: draft.noteId,
    caretForButton: buttonPlace,
    onInsert: (text, at) => (at === null ? setContent(text) : place(text, at, at)),
  });

  const preview = useLivePreview({ field: contentRef, content, caret, onText: setContent, onCaret: setCaret, start: practice ? "both" : undefined });

  function openTable(from: number, to: number) {
    setButton(null);
    setTableDialog({ mode: "insert", from, to, table: newTable(3, 3) });
  }

  function pick(block: Block) {
    const field = contentRef.current;
    const range =
      button !== null
        ? { from: button.at, to: button.at }
        : trigger
          ? { from: trigger.from, to: field?.selectionEnd ?? caret }
          : null;
    if (!range) return;
    if (block.id === "table") {
      openTable(range.from, range.to);
      return;
    }
    const result = insertBlock(content, range.from, range.to, block);
    place(result.text, result.selectStart, result.selectEnd);
  }

  function applyTable(table: MdTable) {
    if (!tableDialog) return;
    const markdown = serializeTable(table);
    setTableDialog(null);
    if (tableDialog.mode === "edit") {
      const text = content.slice(0, tableDialog.from) + markdown + content.slice(tableDialog.to);
      const end = tableDialog.from + markdown.length;
      place(text, end, end);
    } else {
      const result = insertBlock(content, tableDialog.from, tableDialog.to, { markdown, select: null });
      place(result.text, result.selectStart, result.selectEnd);
    }
  }

  function cancelTable() {
    setTableDialog(null);
    // The dialog is removed from the page after this returns, which drops focus to
    // the page, so focus goes back through the layout effect, to where the caret was.
    const field = contentRef.current;
    const at = field?.selectionStart ?? caret;
    setSelection((prev) => ({ start: at, end: field?.selectionEnd ?? at, n: (prev?.n ?? 0) + 1 }));
  }

  function openButtonMenu() {
    setActive(0);
    setButton({ query: "", at: buttonPlace() });
    requestAnimationFrame(() => filterRef.current?.focus());
  }

  function closeButtonMenu() {
    setButton(null);
    contentRef.current?.focus();
  }

  function menuKey(event: React.KeyboardEvent, close: () => void) {
    if (event.nativeEvent.isComposing) return false;
    // Escape closes the menu even when the filter leaves nothing to pick.
    if (event.key === "Escape") {
      close();
      event.preventDefault();
      return true;
    }
    if (menuBlocks.length === 0) return false;
    if (event.key === "ArrowDown") setActive((activeIndex + 1) % menuBlocks.length);
    else if (event.key === "ArrowUp") setActive((activeIndex - 1 + menuBlocks.length) % menuBlocks.length);
    else if (event.key === "Enter" && activeBlock) pick(activeBlock);
    else return false;
    event.preventDefault();
    return true;
  }

  function write(id: string, values: TemplateFields) {
    setTitle(values.title);
    setContent(values.content);
    setTags(values.tags);
    setTemplateId(id);
    setPendingId(null);
  }

  function pickTemplate(id: string) {
    const change = planTemplateChange({ current, targetId: id, now: new Date() });
    if (change.action === "none") setPendingId(null);
    else if (change.action === "confirm") setPendingId(id);
    else {
      // A template over an untouched form is not writing yet, so there is nothing to keep.
      if (!dirty) setBaseline({ ...fields, ...change.values });
      write(id, change.values);
    }
  }

  function replaceWithPending() {
    if (pendingId === null) return;
    write(pendingId, applyTemplate(current, pendingId, new Date()));
    contentRef.current?.focus();
  }

  function keepMyText() {
    setPendingId(null);
    contentRef.current?.focus();
  }

  return (
    <div {...preview.root} className="flex flex-col gap-3">
      {practice && <PracticeCard text={content} unsaved={dirty} />}
      {offer && (
        <DraftNotice
          label="Unfinished note"
          actions={
            <>
              <DraftButton onClick={continueOffered}>Continue it</DraftButton>
              <DraftButton onClick={discardOffered}>Discard</DraftButton>
            </>
          }
        >
          You began <strong>{offer.fields.title.trim() || "an untitled note"}</strong> on {draftTime(offer.at)} and did not create it.
        </DraftNotice>
      )}
      {newer && (
        <NoteConflict
          refusal={refusal}
          newer={newer}
          changed={changedFields(fields, newer)}
          saving={saving}
          onSaveMine={saveMine}
          onUseNewer={takeNewer}
        />
      )}
      {restored && dirty && !newer && (
        <DraftNotice label="Unsaved text" actions={<DraftButton onClick={discardRestored}>Discard it</DraftButton>}>
          This is your unsaved text from {draftTime(restored.at)}.
        </DraftNotice>
      )}

      <form
        ref={form}
        action={formAction}
        onSubmit={() => setSent(fields)}
        onChange={(event) => {
          const field = event.target as unknown as HTMLSelectElement;
          if (field.name === "projectId" || field.name === "courseId")
            setPicks((before) => ({ ...before, [field.name]: field.value || null }));
        }}
        className="flex flex-col gap-4"
      >
        {initial && <input ref={baseField} type="hidden" name="base" value={base} readOnly />}
        {templatePicker && (
          <div data-chrome>
            <TemplatePicker
              templates={NOTE_TEMPLATES}
              selectedId={templateId}
              pendingName={pendingId === null ? null : getTemplate(pendingId).name}
              onPick={pickTemplate}
              onReplace={replaceWithPending}
              onKeep={keepMyText}
            />
          </div>
        )}

        <input
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Note title"
          required
          maxLength={200}
          aria-label="Note title"
          // Hidden only once it has a title: a browser cannot point at a required field that is not there.
          hidden={preview.full && title.trim() !== ""}
          className="w-full rounded-lg border border-control bg-surface px-3 py-2.5 text-lg font-semibold text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
        />

        <div className="-mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {preview.view !== "read" && (
              <>
                <button
                  type="button"
                  onClick={() => (button ? closeButtonMenu() : openButtonMenu())}
                  aria-expanded={button !== null}
                  aria-controls={button !== null ? menuId : undefined}
                  className="min-h-11 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle"
                >
                  Insert block
                </button>
                {images.button}
                {inTable && (
                  <button
                    type="button"
                    onClick={() =>
                      setTableDialog({ mode: "edit", from: inTable.from, to: inTable.to, table: inTable.table })
                    }
                    className="min-h-11 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle"
                  >
                    Edit this table
                  </button>
                )}
              </>
            )}
            {preview.outline}
          </div>
          {preview.views}
          {preview.view !== "read" && (
            <span className="w-full text-xs text-text-muted">
              Type <kbd className="rounded bg-surface-subtle px-1 font-mono">/</kbd> on an empty line for the same menu,{" "}
              <kbd className="rounded bg-surface-subtle px-1 font-mono">[[</kbd> to link a note. Paste or drop an image into the text.
            </span>
          )}
        </div>

        {(button !== null || slashOpen) && (
          <div
            role="group"
            aria-label="Insert a block"
            className="rounded-xl border border-control bg-surface p-2 shadow-card"
          >
            {button !== null && (
              <input
                ref={filterRef}
                value={button.query}
                onChange={(event) => {
                  setButton({ ...button, query: event.target.value });
                  setActive(0);
                }}
                onKeyDown={(event) => {
                  if (!menuKey(event, closeButtonMenu) && event.key === "Enter") event.preventDefault();
                }}
                aria-label="Filter blocks"
                aria-controls={menuId}
                aria-activedescendant={activeBlock ? optionId(menuId, activeBlock) : undefined}
                placeholder="Type to filter, such as call"
                maxLength={24}
                className="mb-1.5 min-h-11 w-full rounded-lg border border-control bg-surface px-3 text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
              />
            )}
            {menuBlocks.length > 0 ? (
              <BlockMenu
                id={menuId}
                blocks={menuBlocks}
                active={activeIndex}
                onActive={setActive}
                onPick={pick}
              />
            ) : (
              <p role="status" className="px-2 py-2 text-sm text-text-muted">
                Nothing matches. Clear the filter to see every block.
              </p>
            )}
          </div>
        )}

        {preview.lay(
          <div className="relative">
            <textarea
              ref={contentRef}
              name="content"
              value={content}
              onChange={(event) => {
                setContent(event.target.value);
                setCaret(event.target.selectionStart);
                setActive(0);
                links.typed(event.target.value, event.target.selectionStart);
                // A dismissal lasts only while that slash is still there.
                if (!slashTrigger(event.target.value, event.target.selectionStart)) setDismissedAt(null);
              }}
              onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
              // Going back to the text ends the Insert block menu: its insertion point
              // was where the caret was when it opened, and the text may change from here.
              onFocus={() => {
                caretPlaced.current = true;
                setButton(null);
              }}
              onBlur={links.left}
              onScroll={() => {
                links.scrolled();
                preview.scrolled();
              }}
              onKeyDown={(event) => {
                links.keyDown(event);
                if (slashOpen)
                  menuKey(event, () => {
                    if (trigger) setDismissedAt(trigger.from);
                  });
              }}
              aria-controls={slashOpen ? menuId : undefined}
              aria-haspopup={slashOpen ? "listbox" : undefined}
              aria-autocomplete="list"
              aria-activedescendant={slashOpen && activeBlock ? optionId(menuId, activeBlock) : undefined}
              placeholder="Start writing…"
              rows={16}
              aria-label="Note content"
              {...links.aria}
              {...images.handlers}
              className={`block w-full resize-y rounded-lg border bg-surface ${images.over ? "border-accent ring-2 ring-accent" : "border-control"} ${preview.fieldClass} px-3 py-2.5 font-mono text-sm leading-relaxed text-text placeholder:text-text-faint focus:border-accent focus:outline-none`}
            />
            {links.menu}
          </div>,
        )}
        {images.status}

        <div className="flex flex-wrap items-center gap-3">
          <input
            name="tags"
            value={tags}
            onChange={(event) => setTags(event.target.value)}
            placeholder="Tags, comma separated"
            aria-label="Tags"
            className="min-w-48 flex-1 rounded-lg border border-control bg-surface px-3 py-2 text-sm text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
          />

          <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-text-muted">
            <input
              type="checkbox"
              name="isFavorite"
              checked={isFavorite}
              onChange={(event) => setIsFavorite(event.target.checked)}
              className="size-4 accent-[var(--accent)]"
            />
            Favorite
          </label>

          <ProjectSelect key={`project-${epoch}`} projects={projects} defaultValue={picks.projectId} />
          <CourseSelect key={`course-${epoch}`} courses={courses} defaultValue={picks.courseId} />
        </div>

        {state && !state.success && (!refusal || newer) && (
          <p
            role="alert"
            className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger"
          >
            {state.error.message}
          </p>
        )}

        {state?.success && !dirty && (
          <p className="text-sm text-text-muted" role="status">
            Saved and re-indexed.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <SaveButton label={submitLabel} />
          {dirty && (
            <p className={`text-xs ${atRisk ? "font-semibold text-danger" : "text-text-muted"}`}>
              {atRisk
                ? "This browser cannot keep a copy of your changes. Save before you leave."
                : "Not saved yet. If you leave, this browser keeps your text."}
            </p>
          )}
        </div>
      </form>

      {tableDialog && (
        <TableEditor
          initial={tableDialog.table}
          mode={tableDialog.mode}
          onApply={applyTable}
          onCancel={cancelTable}
        />
      )}

      {onDelete && (
        <form
          action={onDelete}
          onSubmit={() => {
            if (draft.noteId !== null) forgetDrafts(draft.noteId);
          }}
          className="border-t border-border-subtle pt-3"
        >
          <DeleteButton />
        </form>
      )}
    </div>
  );
}
