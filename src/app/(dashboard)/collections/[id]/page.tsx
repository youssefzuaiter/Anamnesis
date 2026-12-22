import Link from "next/link";
import { scopeHref } from "@/lib/assistant-scope";
import { notFound } from "next/navigation";
import { AppError } from "@/lib/api-response";
import { requireUserId } from "@/lib/session";
import { weekStartOf } from "@/lib/collection";
import { CollectionDelete } from "@/components/collection-delete";
import { CollectionBoard } from "@/components/collection-board";
import { CollectionTabs } from "@/components/collection-tabs";
import { CollectionToolbar } from "@/components/collection-toolbar";
import { TableView, WeekView } from "@/components/collection-views";
import { collectionHref, conditionText, readWithout, sortRows, type Shown } from "@/lib/collection-views";
import { cardDetails, dueInCollection, revisitDates, runCollection, COLLECTION_NOTE_LIMIT } from "@/services/collection-service";

export const metadata = { title: "Collection · Anamnesis" };

function todayText(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default async function CollectionPage({ params, searchParams }: PageProps<"/collections/[id]">) {
  const userId = await requireUserId();
  const { id } = await params;
  const query = await searchParams;
  const text = (value: string | string[] | undefined, max: number) => (typeof value === "string" && value !== "" ? value.slice(0, max) : null);
  const without = readWithout(query.without);
  const run = await runCollection(userId, id, { view: query.view, group: query.group, without }).catch((error) => {
    if (error instanceof AppError && error.code === "RESOURCE_NOT_FOUND") return null;
    throw error;
  });
  if (!run) notFound();
  const { spec, saved, views, active, definitions, missing, truncated } = run;
  const shown: Shown = { view: active, group: text(query.group, 60), sort: text(query.sort, 60), q: text(query.q, 100), without, week: spec.view === "week" ? text(query.week, 10) : null };
  const find = shown.q?.trim().toLowerCase();
  const rows = sortRows(find ? run.rows.filter((r) => r.title.toLowerCase().includes(find)) : run.rows, shown.sort, definitions);
  const today = todayText();
  const week = (typeof query.week === "string" ? weekStartOf(query.week) : null) ?? weekStartOf(today)!;
  const groupDef = spec.groupBy ? definitions.find((d) => d.name === spec.groupBy) : undefined;
  const dateDef = spec.dateBy ? definitions.find((d) => d.name === spec.dateBy) : undefined;
  const isBoard = spec.view === "board" && groupDef !== undefined;
  const [details, due, revisit] = await Promise.all([isBoard ? cardDetails(userId, rows.map((r) => r.id)) : {}, dueInCollection(userId, run.rows.map((r) => r.id)), spec.view === "table" ? revisitDates(userId, rows.map((r) => r.id)) : {}]);

  return (
    <div className="mx-auto max-w-6xl">
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-text-muted">
        <Link href="/collections" className="hover:underline">Collections</Link> / {spec.name}
      </nav>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold tracking-tight text-text">{spec.name}</h1>
          <p className="mt-1 text-sm text-text-muted">
            {rows.length} {rows.length === 1 ? "note" : "notes"}
            {spec.tag && <> · tagged #{spec.tag}</>}
            {saved.conditions.length > 0 && <> · {saved.conditions.length} {saved.conditions.length === 1 ? "condition" : "conditions"}</>}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Link href={scopeHref({ kind: "collection", id })} className="inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text hover:bg-surface-subtle sm:min-h-9">
            Ask about this collection
          </Link>
          <Link href={`/collections/${id}/edit`} className="inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3.5 text-sm font-semibold text-text hover:bg-surface-subtle sm:min-h-9">
            Edit
          </Link>
          <CollectionDelete id={id} name={spec.name} />
        </div>
      </header>

      <CollectionTabs id={id} saved={saved} views={views} active={active} definitions={definitions} />

      {missing.length > 0 && (
        <p role="alert" className="mb-4 rounded-xl border border-warn/40 bg-warn-soft px-3.5 py-2.5 text-sm text-text">
          This collection uses {missing.length === 1 ? "a property" : "properties"} you removed: {missing.join(", ")}. Edit the collection to fix it.
        </p>
      )}
      {truncated && (
        <p className="mb-4 rounded-xl border border-border-subtle px-3.5 py-2.5 text-sm text-text-muted">
          Only your {COLLECTION_NOTE_LIMIT.toLocaleString("en-GB")} most recently edited notes were read. Add a tag to the collection to narrow it.
        </p>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="min-w-0">
          <CollectionToolbar key={active ?? "first"} id={id} shown={shown} saved={saved} kind={spec.view} groupBy={spec.groupBy} definitions={definitions} />
          {rows.length === 0 && (
            <p className="mb-3 rounded-xl border border-dashed border-border-strong px-4 py-6 text-center text-sm text-text-muted">
              {find && run.rows.length > 0 ? `No title here contains “${shown.q}”.` : "No note matches this collection."}
            </p>
          )}
          {spec.view === "board"
            ? groupDef && <CollectionBoard key={`${active}:${groupDef.name}`} collectionId={id} rows={rows} spec={spec} def={groupDef} definitions={definitions} details={details} today={today} />
            : rows.length > 0 &&
              (spec.view === "week" ? (
                dateDef && <WeekView rows={rows} def={dateDef} start={week} href={(w) => collectionHref(id, { ...shown, week: w })} />
              ) : (
                <TableView rows={rows} spec={spec} definitions={definitions} revisit={revisit} now={new Date()} />
              ))}
        </div>
        <aside aria-label="About this collection" className="space-y-4">
          <section aria-labelledby="which-notes" className="rounded-xl border border-border-subtle bg-surface p-4 shadow-card">
            <h2 id="which-notes" className="text-sm font-semibold text-text">Which notes</h2>
            <ul className="mt-2 space-y-1 break-words text-sm text-text-muted">
              {saved.tag && <li>Tagged #{saved.tag}</li>}
              {saved.conditions.map((c, i) => <li key={i}>{conditionText(c)}</li>)}
              {!saved.tag && saved.conditions.length === 0 && <li>Every note</li>}
            </ul>
          </section>
          {due.length > 0 && (
            <section aria-labelledby="coming-back" className="rounded-xl border border-accent/30 bg-accent-soft p-4">
              <h2 id="coming-back" className="text-sm font-semibold text-text">Coming back today</h2>
              <ul className="mt-1">
                {due.map((d) => (
                  <li key={d.noteId}><Link href={`/notes/${d.noteId}`} className="inline-flex min-h-11 items-center break-words text-sm text-accent-ink underline sm:min-h-8">{d.title}</Link></li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
