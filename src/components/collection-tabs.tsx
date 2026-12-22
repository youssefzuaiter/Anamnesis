"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { addViewAction, removeViewAction, renameViewAction } from "@/actions/collections";
import { MAX_COLLECTION_NAME, MAX_COLUMNS, VIEWS, type CollectionSpec, type ViewKind } from "@/lib/collection";
import { MAX_EXTRA_VIEWS, collectionHref, type ExtraView } from "@/lib/collection-views";
import type { PropertyDefinitionLike } from "@/lib/note-properties";

const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-base text-text sm:min-h-9 sm:text-sm";
const BUTTON = "inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text hover:bg-surface-subtle disabled:opacity-50 sm:min-h-9";
const LABEL = "flex flex-col gap-1 text-xs font-semibold text-text-muted";
const KIND: Record<ViewKind, string> = { table: "Table", board: "Board", week: "Week" };

/** The views of a collection as links. The first is the collection's own (changed with Edit); the others can be renamed and removed here. */
export function CollectionTabs({ id, saved, views, active, definitions }: { id: string; saved: CollectionSpec; views: ExtraView[]; active: string | null; definitions: PropertyDefinitionLike[] }) {
  const router = useRouter();
  const uid = useId();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ViewKind>("table");
  const [columns, setColumns] = useState<string[]>([]);
  const selects = definitions.filter((d) => d.type === "select");
  const dates = definitions.filter((d) => d.type === "date");
  const [groupBy, setGroupBy] = useState(selects[0]?.name ?? "");
  const [dateBy, setDateBy] = useState(dates[0]?.name ?? "");
  const adding = useRef<HTMLDialogElement>(null);
  const editing = useRef<HTMLDialogElement>(null);
  const [newName, setNewName] = useState("");
  const current = views.find((v) => v.id === active);

  const run = (work: () => Promise<{ success: boolean; error: { message: string } | null }>, done: () => void) => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await work();
        if (result.success) done();
        else setError(result.error?.message ?? "Try again.");
      } catch {
        setError("Could not reach the server. Try again.");
      }
    });
  };

  const tab = (key: string | null, label: string) => (
    <Link
      key={key ?? "first"}
      href={collectionHref(id, { view: key })}
      aria-current={active === key ? "page" : undefined}
      className={`-mb-px inline-flex min-h-11 max-w-48 shrink-0 items-center border-b-2 px-3 text-sm font-semibold sm:min-h-10 ${active === key ? "border-accent text-accent-ink" : "border-transparent text-text-muted hover:text-text"}`}
    >
      <span className="truncate">{label}</span>
    </Link>
  );

  return (
    <>
      <div className="mb-4 flex items-end gap-1 border-b border-border-subtle">
        <nav aria-label="Views" className="flex min-w-0 overflow-x-auto">
          {tab(null, KIND[saved.view])}
          {views.map((v) => tab(v.id, v.name))}
        </nav>
        {current && (
          <button type="button" onClick={() => { setNewName(current.name); setError(null); editing.current?.showModal(); }} className="inline-flex min-h-11 shrink-0 items-center px-2 text-sm text-text-muted hover:text-text sm:min-h-10">
            View options
          </button>
        )}
        {views.length < MAX_EXTRA_VIEWS && (
          <button type="button" onClick={() => { setError(null); adding.current?.showModal(); }} className="inline-flex min-h-11 shrink-0 items-center px-2 text-sm font-semibold text-accent-ink hover:underline sm:min-h-10">
            + Add a view
          </button>
        )}
      </div>

      <dialog ref={adding} aria-label="Add a view" className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border-subtle bg-surface p-4 text-text shadow-card backdrop:bg-black/50">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            let made = "";
            run(
              async () => {
                const result = await addViewAction(id, { name, view: kind, groupBy: kind === "board" ? groupBy : null, dateBy: kind === "week" ? dateBy : null, columns: kind === "week" ? [] : columns });
                if (result.success) made = result.data.id;
                return result;
              },
              () => {
                adding.current?.close();
                setName("");
                setColumns([]);
                router.push(collectionHref(id, { view: made }));
              },
            );
          }}
        >
          <h2 className="text-base font-semibold">Add a view</h2>
          <p className="text-sm text-text-muted">The same notes, shown another way.</p>
          <label className={LABEL}>View name<input value={name} required maxLength={MAX_COLLECTION_NAME} onChange={(e) => setName(e.target.value)} className={FIELD} /></label>
          <label className={LABEL}>
            Show the notes as
            <select value={kind} onChange={(e) => setKind(e.target.value as ViewKind)} className={FIELD}>
              {VIEWS.map((v) => <option key={v} value={v}>{KIND[v]}</option>)}
            </select>
          </label>
          {kind === "board" && (
            <label className={LABEL}>
              Group by
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className={FIELD}>
                {selects.length === 0 && <option value="">No select property yet</option>}
                {selects.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>
            </label>
          )}
          {kind === "week" && (
            <label className={LABEL}>
              Place notes by
              <select value={dateBy} onChange={(e) => setDateBy(e.target.value)} className={FIELD}>
                {dates.length === 0 && <option value="">No date property yet</option>}
                {dates.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>
            </label>
          )}
          {kind !== "week" && definitions.length > 0 && (
            <fieldset>
              <legend className="text-xs font-semibold text-text-muted">{kind === "table" ? "Columns" : "Shown on each card"} (up to {MAX_COLUMNS})</legend>
              <div className="flex max-h-40 flex-wrap gap-x-4 overflow-y-auto">
                {definitions.map((d) => (
                  <label key={d.name} htmlFor={`${uid}-${d.name}`} className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
                    <input
                      id={`${uid}-${d.name}`}
                      type="checkbox"
                      checked={columns.includes(d.name)}
                      disabled={!columns.includes(d.name) && columns.length >= MAX_COLUMNS}
                      onChange={() => setColumns((all) => (all.includes(d.name) ? all.filter((c) => c !== d.name) : [...all, d.name]))}
                      className="size-5 accent-accent"
                    />
                    {d.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => adding.current?.close()} className={`${BUTTON} border-transparent`}>Cancel</button>
            <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60 sm:min-h-9">{pending ? "Adding…" : "Add view"}</button>
          </div>
        </form>
      </dialog>

      <dialog ref={editing} aria-label="View options" className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-border-subtle bg-surface p-4 text-text shadow-card backdrop:bg-black/50">
        {current && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => renameViewAction(id, current.id, newName), () => editing.current?.close()); }}>
            <label className={LABEL}>New name for this view<input value={newName} required maxLength={MAX_COLLECTION_NAME} onChange={(e) => setNewName(e.target.value)} className={FIELD} /></label>
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <div className="flex flex-wrap justify-between gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (!window.confirm(`Remove the view "${current.name}"? Your notes are not changed.`)) return;
                  run(() => removeViewAction(id, current.id), () => { editing.current?.close(); router.push(collectionHref(id, {})); });
                }}
                className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-danger hover:bg-danger-soft disabled:opacity-60 sm:min-h-9"
              >
                Remove view
              </button>
              <span className="flex gap-2">
                <button type="button" onClick={() => editing.current?.close()} className={`${BUTTON} border-transparent`}>Cancel</button>
                <button type="submit" disabled={pending} className={BUTTON}>Rename</button>
              </span>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
