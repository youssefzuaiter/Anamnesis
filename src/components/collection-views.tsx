import Link from "next/link";
import { groupBoard, groupWeek, propertyValue, shiftWeek, type CollectionSpec } from "@/lib/collection";
import type { PropertyDefinitionLike, PropertyValue } from "@/lib/note-properties";
import { DuePill, OptionPill, TonePill } from "@/components/tone-pill";
import { optionTone } from "@/lib/palette";
import type { CollectionRow } from "@/services/collection-service";

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const EDITED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

function show(def: PropertyDefinitionLike, value: PropertyValue | null) {
  if (value === null) return <span className="text-text-muted">–</span>;
  if (def.type === "checkbox") return value === true ? <span aria-label="Checked">✓</span> : <span className="text-text-muted" aria-label="Not checked">–</span>;
  if (def.type === "date" && typeof value === "string") return <DuePill date={value} />;
  if (def.type === "select" && typeof value === "string") return <OptionPill options={def.options} value={value} />;
  if (def.type === "link" && typeof value === "string")
    return (
      <a href={value} target="_blank" rel="noopener noreferrer" className="break-all text-accent-ink underline">
        {value.replace(/^https?:\/\//, "").slice(0, 40)}
      </a>
    );
  return String(value);
}

const NoteLink = ({ row }: { row: CollectionRow }) => (
  <Link href={`/notes/${row.id}`} className="font-medium text-text hover:underline">
    {row.title}
    {row.locked && <span className="ml-1.5 rounded-full bg-surface-subtle px-1.5 py-0.5 text-xs font-normal text-text-muted">Locked</span>}
  </Link>
);

export function TableView({ rows, spec, definitions }: { rows: CollectionRow[]; spec: CollectionSpec; definitions: PropertyDefinitionLike[] }) {
  const columns = spec.columns.flatMap((name) => definitions.filter((d) => d.name === name));
  return (
    <div className="overflow-x-auto rounded-xl border border-border-subtle">
      <table className="w-full min-w-max text-left text-sm">
        <thead className="bg-surface-subtle text-xs text-text-muted">
          <tr>
            <th scope="col" className="px-3 py-2 font-semibold">Note</th>
            {columns.map((d) => (
              <th key={d.name} scope="col" className="px-3 py-2 font-semibold">{d.name}</th>
            ))}
            <th scope="col" className="px-3 py-2 font-semibold">Edited</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border-subtle">
              <th scope="row" className="max-w-72 px-3 py-2 font-normal"><NoteLink row={row} /></th>
              {columns.map((d) => (
                <td key={d.name} className="px-3 py-2 text-text">{show(d, propertyValue(row, d))}</td>
              ))}
              <td className="px-3 py-2 text-text-muted">{EDITED.format(row.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BoardView({ rows, def }: { rows: CollectionRow[]; def: PropertyDefinitionLike }) {
  const columns = groupBoard(rows, def);
  const tone = (option: string | null) => (option === null ? null : optionTone(def.options, option));
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {columns.map((column) => (
        <section
          key={column.name}
          aria-label={`${def.name}: ${column.name}`}
          style={{ borderTopColor: tone(column.option) ? `var(--tone-${tone(column.option)}-edge)` : undefined }}
          className="min-w-0 rounded-xl border border-t-4 border-border-subtle bg-surface-subtle/50 p-3"
        >
          <h2 className="mb-2 flex items-baseline justify-between gap-2 text-sm font-semibold text-text">
            {column.option && tone(column.option) ? <TonePill tone={tone(column.option)!}>{column.name}</TonePill> : <span className="truncate">{column.name}</span>}
            <span className="text-xs font-normal text-text-muted">{column.rows.length}</span>
          </h2>
          <ul className="space-y-2">
            {column.rows.map((row) => (
              <li key={row.id} className="rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm">
                <NoteLink row={row} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function WeekView({ rows, def, start, collectionId }: { rows: CollectionRow[]; def: PropertyDefinitionLike; start: string; collectionId: string }) {
  const week = groupWeek(rows, def, start);
  const prev = shiftWeek(start, -1);
  const next = shiftWeek(start, 1);
  const first = week.days[0];
  const last = week.days[6];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <Link href={`/collections/${collectionId}?week=${prev}`} className="inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3 font-semibold hover:bg-surface-subtle sm:min-h-9">Previous week</Link>
        <span className="font-semibold text-text">{DAY.format(new Date(`${first.date}T00:00:00Z`))} to {DAY.format(new Date(`${last.date}T00:00:00Z`))}</span>
        <Link href={`/collections/${collectionId}?week=${next}`} className="inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3 font-semibold hover:bg-surface-subtle sm:min-h-9">Next week</Link>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {week.days.map((day) => (
          <section key={day.date} aria-label={day.label} className="min-w-0 rounded-xl border border-border-subtle p-2.5">
            <h2 className="mb-1.5 text-xs font-semibold text-text-muted">{day.label}</h2>
            <ul className="space-y-1.5">
              {day.rows.map((row) => (
                <li key={row.id} className="rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-sm">
                  <NoteLink row={row} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-3 text-sm text-text-muted">
        {week.elsewhere} in other weeks · {week.undated.length} without a date
      </p>
      {week.undated.length > 0 && (
        <details className="mt-1 text-sm">
          <summary className="min-h-11 cursor-pointer py-2 text-text-muted hover:text-text sm:min-h-9">Show the notes without a date</summary>
          <ul className="space-y-1.5 pb-2">
            {week.undated.map((row) => (
              <li key={row.id}><NoteLink row={row} /></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
