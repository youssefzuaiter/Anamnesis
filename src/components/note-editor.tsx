"use client";

import { useActionState, useId, useLayoutEffect, useRef, useState } from "react";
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
import { findTableAt, newTable, serializeTable, type MdTable } from "@/lib/md-table";

type EditorAction<T> = (
  prevState: ApiResponse<T> | null,
  formData: FormData,
) => Promise<ApiResponse<T>>;

type NoteEditorProps<T> = {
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
};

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
}: NoteEditorProps<T>) {
  const [state, formAction] = useActionState(action, null);
  const [isFavorite, setIsFavorite] = useState(initial?.isFavorite ?? false);

  // Controlled, because a template pick writes into these fields. React 19
  // resets uncontrolled fields to their defaultValue when a form action ends,
  // which would drop what a pick wrote if a save came back with an error.
  const [title, setTitle] = useState(initial?.title ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [tags, setTags] = useState(initial?.tags.join(", ") ?? "");
  const [templateId, setTemplateId] = useState(
    templatePicker?.initialTemplateId ?? BLANK_TEMPLATE_ID,
  );
  const [pendingId, setPendingId] = useState<string | null>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const current = { templateId, title, content, tags };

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
    const field = contentRef.current;
    setActive(0);
    setButton({ query: "", at: caretPlaced.current ? (field?.selectionEnd ?? content.length) : content.length });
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
    else write(id, change.values);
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
    <div className="flex flex-col gap-3">
      <form action={formAction} className="flex flex-col gap-4">
        {templatePicker && (
          <TemplatePicker
            templates={NOTE_TEMPLATES}
            selectedId={templateId}
            pendingName={pendingId === null ? null : getTemplate(pendingId).name}
            onPick={pickTemplate}
            onReplace={replaceWithPending}
            onKeep={keepMyText}
          />
        )}

        <input
          name="title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Note title"
          required
          maxLength={200}
          aria-label="Note title"
          className="w-full rounded-lg border border-control bg-surface px-3 py-2.5 text-lg font-semibold text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
        />

        <div className="-mb-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => (button ? closeButtonMenu() : openButtonMenu())}
            aria-expanded={button !== null}
            aria-controls={button !== null ? menuId : undefined}
            className="min-h-11 rounded-lg border border-control bg-surface px-3.5 text-sm font-semibold text-text transition-colors hover:bg-surface-subtle"
          >
            Insert block
          </button>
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
          <span className="text-xs text-text-muted">
            Type <kbd className="rounded bg-surface-subtle px-1 font-mono">/</kbd> on an empty line for the same menu.
          </span>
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

        <textarea
          ref={contentRef}
          name="content"
          value={content}
          onChange={(event) => {
            setContent(event.target.value);
            setCaret(event.target.selectionStart);
            setActive(0);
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
          onKeyDown={(event) => {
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
          className="w-full resize-y rounded-lg border border-control bg-surface px-3 py-2.5 font-mono text-sm leading-relaxed text-text placeholder:text-text-faint focus:border-accent focus:outline-none"
        />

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

          <ProjectSelect projects={projects} defaultValue={initial?.projectId} />
          <CourseSelect courses={courses} defaultValue={initial?.courseId} />
        </div>

        {state && !state.success && (
          <p
            role="alert"
            className="rounded-lg bg-danger-soft px-3 py-2.5 text-sm text-danger"
          >
            {state.error.message}
          </p>
        )}

        {state?.success && (
          <p className="text-sm text-text-muted" role="status">
            Saved and re-indexed.
          </p>
        )}

        <div className="flex items-center gap-2">
          <SaveButton label={submitLabel} />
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
        <form action={onDelete} className="border-t border-border-subtle pt-3">
          <DeleteButton />
        </form>
      )}
    </div>
  );
}
