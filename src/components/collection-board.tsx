"use client";

import Link from "next/link";
import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { addCollectionNoteAction } from "@/actions/collections";
import { setNotePropertyAction } from "@/actions/note-properties";
import { DuePill, OptionPill, TonePill } from "@/components/tone-pill";
import { groupBoard, matches, propertyValue, type CollectionSpec } from "@/lib/collection";
import { boardSummary, cardProperties, moveRow } from "@/lib/collection-views";
import { COLLECTION_DRAG_MIME } from "@/lib/domain";
import type { PropertyDefinitionLike } from "@/lib/note-properties";
import { optionTone } from "@/lib/palette";
import type { CardDetails, CollectionRow } from "@/services/collection-service";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-lg border border-border-strong px-3 text-sm font-semibold text-text hover:bg-surface-subtle disabled:opacity-50 sm:min-h-9";
/** How long after a move is saved a late rebuild of the page may still put focus back on the moved card. */
const FOCUS_GRACE_MS = 4000;

/** "Today" for a card in the last column: every date is far ahead of it, so none reads as overdue or soon. */
const LONG_AGO = "1000-01-01";

type Notice = { text: string; undo?: { id: string; title: string; to: string | null }; open?: string };

/**
 * A collection as a board. Moving a card changes one property of that note, by dragging it to another column or with its Move button
 * (the way for a keyboard and a phone). Below `sm` one column shows at a time, chosen with the counts above the board.
 */
export function CollectionBoard({ collectionId, rows, spec, def, definitions, details, today }: {
  collectionId: string;
  rows: CollectionRow[];
  spec: CollectionSpec;
  def: PropertyDefinitionLike;
  definitions: PropertyDefinitionLike[];
  details: CardDetails;
  today: string;
}) {
  const [pending, startTransition] = useTransition();
  const [shown, applyMove] = useOptimistic(rows, (state, move: { id: string; to: string | null }) => moveRow(state, move.id, def.name, move.to));
  const [only, setOnly] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [moving, setMoving] = useState<CollectionRow | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const owning = useRef<{ id: string; until: number } | null>(null);

  const columns = groupBoard(shown, def);
  const summary = boardSummary(shown, { ...spec, groupBy: def.name }, definitions, today);
  const tone = (option: string | null) => (option === null ? null : optionTone(def.options, option));
  // A column that is no longer there (an emptied "No value") stops being the one chosen.
  const chosen = columns.some((c) => c.name === only) ? only : null;
  const onPhone = chosen ?? columns[0]?.name;

  // A moved card is a new element in another column, so focus would fall to the page. It goes back to the card, also when the page is
  // rebuilt a little after the save, unless the person has moved on to something else.
  useEffect(() => {
    const owner = owning.current;
    if (!owner) return;
    if (pending) owner.until = Infinity;
    else if (owner.until === Infinity) owner.until = Date.now() + FOCUS_GRACE_MS;
    if (Date.now() > owner.until) {
      owning.current = null;
      return;
    }
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const card = root.current?.querySelector<HTMLElement>(`[data-move="${owner.id}"]`);
    (card && card.getClientRects().length > 0 ? card : root.current?.querySelector<HTMLElement>("[data-shown]"))?.focus();
  }, [pending, shown, rows]);

  function move(id: string, title: string, to: string | null, undoing = false) {
    const row = shown.find((r) => r.id === id);
    const from = row ? (propertyValue(row, def) as string | null) : null;
    if (busy.current || pending || row?.locked || (row && from === to)) return;
    busy.current = true;
    owning.current = { id, until: Infinity };
    setError(null);
    setNotice(null);
    startTransition(async () => {
      applyMove({ id, to });
      try {
        const result = await setNotePropertyAction(id, def.name, to);
        if (!result.success) {
          setError(result.error.message);
          return;
        }
        const after = row && moveRow([row], id, def.name, to)[0];
        const left = after && !matches(after, spec, definitions) ? " It no longer matches this collection's conditions, so it is not listed." : "";
        setNotice({ text: `${undoing ? "Moved back" : "Moved"} “${title}” to ${to ?? "No value"}.${left}`, undo: undoing ? undefined : { id, title, to: from } });
      } catch {
        setError("Could not reach the server. Try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  function openMove(row: CollectionRow) {
    setMoving(row);
    dialog.current?.showModal();
  }

  return (
    <section ref={root} aria-label="Board" className="flex min-w-0 flex-col gap-3">
      <div className="rounded-xl border border-border-subtle bg-surface p-3">
        <div role="group" aria-label={`Show one ${def.name}`} className="flex flex-wrap gap-2">
          {columns.map((c) => (
            <button
              key={c.name}
              type="button"
              data-shown={onPhone === c.name || undefined}
              aria-pressed={chosen === c.name}
              onClick={() => setOnly(chosen === c.name ? null : c.name)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm sm:min-h-9 ${chosen === c.name ? "border-accent bg-accent-soft text-accent-ink" : `border-border-subtle text-text hover:bg-surface-subtle ${chosen === null && onPhone === c.name ? "max-sm:border-accent max-sm:bg-accent-soft" : ""}`}`}
            >
              <span aria-hidden className="size-2.5 rounded-full" style={{ background: tone(c.option) ? `var(--tone-${tone(c.option)}-edge)` : "var(--color-border-strong)" }} />
              <span className="max-w-40 truncate">{c.name}</span>
              <span className="font-semibold tabular-nums">{c.rows.length}</span>
              {chosen === null && onPhone === c.name && <span className="sr-only sm:hidden">(shown)</span>}
            </button>
          ))}
        </div>
        {summary && summary.total > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-text-muted">
            <span>{summary.finish}: {summary.finished} of {summary.total}</span>
            <span aria-hidden className="h-2 min-w-24 max-w-64 flex-1 overflow-hidden rounded-full bg-surface-subtle">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${(summary.finished / summary.total) * 100}%` }} />
            </span>
            {summary.overdue > 0 && <TonePill tone="red">{summary.overdue} overdue</TonePill>}
          </div>
        )}
      </div>

      <div role="status" className={notice ? "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-accent/30 bg-accent-soft px-3.5 py-2 text-sm text-text" : "sr-only"}>
        {notice && (
          <>
            <span className="min-w-0 flex-1 break-words">{notice.text}</span>
            {notice.open && <Link href={`/notes/${notice.open}`} className="inline-flex min-h-11 items-center font-semibold text-accent-ink underline sm:min-h-9">Open the note</Link>}
            {notice.undo && (
              <button type="button" disabled={pending} onClick={() => move(notice.undo!.id, notice.undo!.title, notice.undo!.to, true)} className={BUTTON}>
                Undo
              </button>
            )}
          </>
        )}
      </div>
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-sm text-danger">{error}</p>}

      <div className={`grid grid-cols-1 items-start gap-3 ${chosen ? "" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
        {columns.map((column) => (
          <section
            key={column.name}
            aria-label={`${def.name}: ${column.name}`}
            onDragOver={(e) => {
              if (column.option === null || !e.dataTransfer.types.includes(COLLECTION_DRAG_MIME)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== column.name) setOver(column.name);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(e) => {
              if (column.option === null) return;
              e.preventDefault();
              setOver(null);
              setDragging(null);
              const row = shown.find((r) => r.id === e.dataTransfer.getData(COLLECTION_DRAG_MIME));
              if (row) move(row.id, row.title, column.option);
            }}
            style={{ borderTopColor: tone(column.option) ? `var(--tone-${tone(column.option)}-edge)` : undefined }}
            className={`min-w-0 rounded-xl border border-t-4 border-border-subtle p-3 ${over === column.name ? "bg-accent-soft outline-2 -outline-offset-2 outline-accent outline-dashed" : "bg-surface-subtle/50"} ${chosen && chosen !== column.name ? "hidden" : ""} ${onPhone === column.name ? "" : "max-sm:hidden"}`}
          >
            <h2 className="mb-2 flex items-baseline justify-between gap-2 text-sm font-semibold text-text">
              {tone(column.option) ? <TonePill tone={tone(column.option)!}>{column.name}</TonePill> : <span className="truncate">{column.name}</span>}
              <span className="text-xs font-normal text-text-muted">{column.rows.length}</span>
            </h2>
            {column.rows.length === 0 && (
              <p className="rounded-lg border border-dashed border-border-strong px-3 py-4 text-center text-sm text-text-muted">
                Nothing here yet.<span className="max-sm:hidden"> Drop a note here to move it.</span>
              </p>
            )}
            <ul className="space-y-2">
              {column.rows.map((row) => (
                <li
                  key={row.id}
                  draggable={!row.locked && !pending}
                  onDragStart={(e) => {
                    e.dataTransfer.setData(COLLECTION_DRAG_MIME, row.id);
                    e.dataTransfer.effectAllowed = "move";
                    setDragging(row.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  className={`rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm shadow-card ${row.locked ? "" : "sm:cursor-grab"} ${dragging === row.id ? "opacity-50" : ""}`}
                >
                  <Card row={row} spec={{ ...spec, groupBy: def.name }} definitions={definitions} details={details[row.id]} today={today} finished={column.option !== null && column.option === def.options.at(-1)} />
                  {!row.locked && (
                    <button type="button" data-move={row.id} disabled={pending} aria-label={`Move “${row.title}”`} onClick={() => openMove(row)} className="mt-1 flex min-h-11 items-center rounded-lg px-2 text-xs font-semibold text-accent-ink hover:bg-surface-subtle disabled:opacity-50 sm:-ml-2 sm:min-h-7">
                      Move
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {column.option !== null && (
              <NewNote collectionId={collectionId} property={def.name} option={column.option} onMade={(title, made) => setNotice({ text: made.shown ? `Added “${title}” to ${column.name}.` : `Added “${title}”, but it does not match this collection's conditions yet, so it is not listed.`, open: made.id })} />
            )}
          </section>
        ))}
      </div>

      <dialog ref={dialog} aria-label="Move to another column" onClose={() => setMoving(null)} className="m-auto w-full max-w-sm rounded-2xl border border-border-subtle bg-surface p-4 text-text shadow-card backdrop:bg-black/50 max-sm:mb-0 max-sm:max-w-none max-sm:rounded-b-none max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
        {moving && (
          <>
            <p className="text-xs text-text-muted">Set {def.name} to</p>
            <p className="mb-3 break-words font-semibold">{moving.title}</p>
            <div className="flex flex-col gap-2">
              {def.options.filter((option) => option !== propertyValue(moving, def)).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    dialog.current?.close();
                    move(moving.id, moving.title, option);
                  }}
                  className="flex min-h-11 items-center rounded-lg border border-border-strong px-3 text-left hover:bg-surface-subtle"
                >
                  <TonePill tone={tone(option) ?? "gray"}>{option}</TonePill>
                </button>
              ))}
              <button type="button" onClick={() => dialog.current?.close()} className={`${BUTTON} border-transparent`}>Cancel</button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}

function Card({ row, spec, definitions, details, today, finished }: { row: CollectionRow; spec: CollectionSpec; definitions: PropertyDefinitionLike[]; details?: CardDetails[string]; today: string; finished: boolean }) {
  const values = cardProperties(row, spec, definitions);
  return (
    <>
      <Link href={`/notes/${row.id}`} draggable={false} className="break-words font-medium text-text hover:underline">{row.title}</Link>
      {row.locked && <span className="ml-1.5 rounded-full bg-surface-subtle px-1.5 py-0.5 text-xs text-text-muted">Locked</span>}
      {details?.excerpt && <p className="mt-0.5 line-clamp-2 break-words text-xs leading-5 text-text-muted">{details.excerpt}</p>}
      {(details?.place || values.length > 0) && (
        <ul aria-label="Details" className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
          {details?.place && <li className="max-w-full truncate font-semibold">{details.place}</li>}
          {values.map(({ def, value }) => (
            <li key={def.name} className="max-w-full break-words">
              {def.type === "select" ? <OptionPill options={def.options} value={String(value)} /> : <>{def.name}: {def.type === "date" ? <DuePill date={String(value)} today={finished ? LONG_AGO : today} /> : def.type === "checkbox" ? (value ? "yes" : "no") : String(value).slice(0, 60)}</>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function NewNote({ collectionId, property, option, onMade }: { collectionId: string; property: string; option: string; onMade: (title: string, made: { id: string; shown: boolean }) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);

  if (!open)
    return (
      <button type="button" aria-label={`New note in ${option}`} onClick={() => setOpen(true)} className="mt-2 inline-flex min-h-11 w-full items-center rounded-lg px-2 text-sm font-semibold text-text-muted hover:bg-surface hover:text-text sm:min-h-9">
        + New note
      </button>
    );
  return (
    <form
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy.current) return;
        busy.current = true;
        setError(null);
        startTransition(async () => {
          try {
            const result = await addCollectionNoteAction(collectionId, { title, property, option });
            if (!result.success) return setError(result.error.message);
            onMade(title.trim(), result.data);
            setTitle("");
            setOpen(false);
          } catch {
            setError("Could not reach the server. Try again.");
          } finally {
            busy.current = false;
          }
        });
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <input autoFocus aria-label={`Title of the new note in ${option}`} value={title} maxLength={200} required placeholder="Title" onChange={(e) => setTitle(e.target.value)} className="min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-base text-text sm:min-h-9 sm:text-sm" />
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={pending} className={BUTTON}>{pending ? "Adding…" : "Add"}</button>
        <button type="button" onClick={() => setOpen(false)} className={`${BUTTON} border-transparent`}>Cancel</button>
      </div>
    </form>
  );
}
