"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCollectionAction, updateCollectionAction } from "@/actions/collections";
import { MAX_COLLECTION_NAME, MAX_COLUMNS, MAX_CONDITIONS, MAX_TAG, OPS_FOR, VIEWS, type CollectionSpec, type Op, type ViewKind } from "@/lib/collection";
import type { PropertyDefinitionLike } from "@/lib/note-properties";

const FIELD = "min-h-11 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm text-text sm:min-h-9";
const BUTTON = "inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text hover:bg-surface-subtle disabled:opacity-50 sm:min-h-9";
const LABEL = "text-xs font-semibold text-text-muted";

const OP_LABEL: Record<Op, string> = {
  is: "is",
  is_not: "is not",
  contains: "contains",
  gt: "is greater than",
  lt: "is less than",
  before: "is before",
  after: "is after",
  set: "has a value",
  not_set: "is empty",
};
const VIEW_LABEL: Record<ViewKind, string> = { table: "Table", board: "Board", week: "Week" };

type Row = { key: number; property: string; op: Op; value: string };
const byName = (defs: PropertyDefinitionLike[], name: string) => defs.find((d) => d.name === name);
const takesValue = (op: Op) => op !== "set" && op !== "not_set";

function defaultValue(def: PropertyDefinitionLike | undefined, op: Op): string {
  if (!def || !takesValue(op)) return "";
  if (def.type === "select") return def.options[0] ?? "";
  if (def.type === "checkbox") return "true";
  return "";
}

/** Makes or edits a collection. Nothing is sent but the fields; the server checks them all against the account's properties. */
export function CollectionForm({ definitions, id, initial }: { definitions: PropertyDefinitionLike[]; id?: string; initial?: CollectionSpec }) {
  const router = useRouter();
  const uid = useId();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(initial?.name ?? "");
  const [view, setView] = useState<ViewKind>(initial?.view ?? "table");
  const [tag, setTag] = useState(initial?.tag ?? "");
  const selects = definitions.filter((d) => d.type === "select");
  const dates = definitions.filter((d) => d.type === "date");
  const [groupBy, setGroupBy] = useState(initial?.groupBy ?? selects[0]?.name ?? "");
  const [dateBy, setDateBy] = useState(initial?.dateBy ?? dates[0]?.name ?? "");
  const [columns, setColumns] = useState<string[]>(initial?.columns ?? []);
  const [next, setNext] = useState(1000);
  const [rows, setRows] = useState<Row[]>(
    (initial?.conditions ?? []).map((c, i) => ({ key: i, property: c.property, op: c.op, value: c.value === null ? "" : String(c.value) })),
  );
  const [error, setError] = useState<string | null>(null);

  const update = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const addRow = () => {
    const def = definitions[0];
    if (!def) return;
    const op = OPS_FOR[def.type][0];
    setRows((all) => [...all, { key: next, property: def.name, op, value: defaultValue(def, op) }]);
    setNext((n) => n + 1);
  };
  const changeProperty = (row: Row, property: string) => {
    const def = byName(definitions, property);
    if (!def) return;
    const op = OPS_FOR[def.type][0];
    update(row.key, { property, op, value: defaultValue(def, op) });
  };
  const changeOp = (row: Row, op: Op) => update(row.key, { op, value: defaultValue(byName(definitions, row.property), op) });

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const raw = {
      name,
      view,
      tag: tag.trim() === "" ? null : tag,
      conditions: rows.map((r) => {
        const def = byName(definitions, r.property);
        const value = !takesValue(r.op) ? null : def?.type === "checkbox" ? r.value === "true" : r.value;
        return { property: r.property, op: r.op, value };
      }),
      groupBy: view === "board" ? groupBy : null,
      dateBy: view === "week" ? dateBy : null,
      columns,
    };
    startTransition(async () => {
      const result = id ? await updateCollectionAction(id, raw) : await createCollectionAction(raw);
      if (!result.success) {
        setError(result.error.message);
        return;
      }
      const target = id ?? (result.data as { id: string }).id;
      router.push(`/collections/${target}`);
      router.refresh();
    });
  }

  const toggleColumn = (column: string) =>
    setColumns((all) => (all.includes(column) ? all.filter((c) => c !== column) : all.length >= MAX_COLUMNS ? all : [...all, column]));

  return (
    <form onSubmit={submit} className="space-y-5" aria-label={id ? "Edit collection" : "New collection"}>
      <div className="flex flex-wrap gap-3">
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <label htmlFor={`${uid}-name`} className={LABEL}>Name</label>
          <input id={`${uid}-name`} value={name} maxLength={MAX_COLLECTION_NAME} required onChange={(e) => setName(e.target.value)} className={FIELD} />
        </div>
        <div className="flex min-w-40 flex-col gap-1">
          <label htmlFor={`${uid}-view`} className={LABEL}>Show as</label>
          <select id={`${uid}-view`} value={view} onChange={(e) => setView(e.target.value as ViewKind)} className={FIELD}>
            {VIEWS.map((v) => (
              <option key={v} value={v}>{VIEW_LABEL[v]}</option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="space-y-3 rounded-xl border border-border-subtle p-3.5">
        <legend className="px-1 text-sm font-semibold text-text">Which notes</legend>
        <div className="flex max-w-xs flex-col gap-1">
          <label htmlFor={`${uid}-tag`} className={LABEL}>Has the tag (optional)</label>
          <input id={`${uid}-tag`} value={tag} maxLength={MAX_TAG + 1} placeholder="paper" onChange={(e) => setTag(e.target.value)} className={FIELD} />
        </div>
        {rows.map((row, index) => {
          const def = byName(definitions, row.property);
          return (
            <div key={row.key} role="group" aria-label={`Condition ${index + 1}`} className="flex flex-wrap items-end gap-2">
              <div className="flex min-w-36 flex-1 flex-col gap-1">
                <label htmlFor={`${uid}-p${row.key}`} className={LABEL}>Property</label>
                <select id={`${uid}-p${row.key}`} value={row.property} onChange={(e) => changeProperty(row, e.target.value)} className={FIELD}>
                  {!def && <option value={row.property}>{row.property} (removed)</option>}
                  {definitions.map((d) => (
                    <option key={d.name} value={d.name}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex min-w-36 flex-col gap-1">
                <label htmlFor={`${uid}-o${row.key}`} className={LABEL}>Condition</label>
                <select id={`${uid}-o${row.key}`} value={row.op} onChange={(e) => changeOp(row, e.target.value as Op)} className={FIELD}>
                  {(def ? OPS_FOR[def.type] : [row.op]).map((op) => (
                    <option key={op} value={op}>{OP_LABEL[op]}</option>
                  ))}
                </select>
              </div>
              {takesValue(row.op) && def && (
                <div className="flex min-w-36 flex-1 flex-col gap-1">
                  <label htmlFor={`${uid}-v${row.key}`} className={LABEL}>Value</label>
                  {def.type === "select" ? (
                    <select id={`${uid}-v${row.key}`} value={row.value} onChange={(e) => update(row.key, { value: e.target.value })} className={FIELD}>
                      {def.options.map((o) => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  ) : def.type === "checkbox" ? (
                    <select id={`${uid}-v${row.key}`} value={row.value} onChange={(e) => update(row.key, { value: e.target.value })} className={FIELD}>
                      <option value="true">Checked</option>
                      <option value="false">Not checked</option>
                    </select>
                  ) : (
                    <input
                      id={`${uid}-v${row.key}`}
                      type={def.type === "date" ? "date" : def.type === "number" ? "number" : "text"}
                      step={def.type === "number" ? "any" : undefined}
                      value={row.value}
                      maxLength={100}
                      onChange={(e) => update(row.key, { value: e.target.value })}
                      className={FIELD}
                    />
                  )}
                </div>
              )}
              <button type="button" onClick={() => setRows((all) => all.filter((r) => r.key !== row.key))} className={`${BUTTON} text-danger`}>
                Remove<span className="sr-only"> condition {index + 1}</span>
              </button>
            </div>
          );
        })}
        {definitions.length === 0 ? (
          <p className="text-sm text-text-muted">Add a property on any note to filter by it. A collection can still list every note with a tag.</p>
        ) : (
          <button type="button" disabled={rows.length >= MAX_CONDITIONS} onClick={addRow} className={BUTTON}>
            + Add a condition
          </button>
        )}
      </fieldset>

      {view === "board" && (
        <div className="flex max-w-xs flex-col gap-1">
          <label htmlFor={`${uid}-group`} className={LABEL}>Columns are the options of</label>
          <select id={`${uid}-group`} value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className={FIELD}>
            {selects.length === 0 && <option value="">No select property yet</option>}
            {initial?.groupBy && !selects.some((s) => s.name === initial.groupBy) && <option value={initial.groupBy}>{initial.groupBy} (removed)</option>}
            {selects.map((d) => (
              <option key={d.name} value={d.name}>{d.name}</option>
            ))}
          </select>
        </div>
      )}
      {view === "week" && (
        <div className="flex max-w-xs flex-col gap-1">
          <label htmlFor={`${uid}-date`} className={LABEL}>Place notes on their</label>
          <select id={`${uid}-date`} value={dateBy} onChange={(e) => setDateBy(e.target.value)} className={FIELD}>
            {dates.length === 0 && <option value="">No date property yet</option>}
            {initial?.dateBy && !dates.some((s) => s.name === initial.dateBy) && <option value={initial.dateBy}>{initial.dateBy} (removed)</option>}
            {dates.map((d) => (
              <option key={d.name} value={d.name}>{d.name}</option>
            ))}
          </select>
        </div>
      )}
      {view === "table" && definitions.length > 0 && (
        <fieldset className="rounded-xl border border-border-subtle p-3.5">
          <legend className="px-1 text-sm font-semibold text-text">Columns (up to {MAX_COLUMNS})</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {definitions.map((d) => (
              <label key={d.name} className="flex min-h-11 items-center gap-2 text-sm text-text sm:min-h-9">
                <input type="checkbox" checked={columns.includes(d.name)} onChange={() => toggleColumn(d.name)} className="size-5 accent-accent" />
                {d.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-60 sm:min-h-9">
          {pending ? "Saving…" : id ? "Save collection" : "Create collection"}
        </button>
        <span role="status" aria-live="polite" className="text-sm text-danger">{error}</span>
      </div>
    </form>
  );
}
