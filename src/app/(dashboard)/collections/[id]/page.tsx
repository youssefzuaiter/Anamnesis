import Link from "next/link";
import { scopeHref } from "@/lib/assistant-scope";
import { notFound } from "next/navigation";
import { AppError } from "@/lib/api-response";
import { requireUserId } from "@/lib/session";
import { weekStartOf } from "@/lib/collection";
import { CollectionDelete } from "@/components/collection-delete";
import { BoardView, TableView, WeekView } from "@/components/collection-views";
import { runCollection, COLLECTION_NOTE_LIMIT } from "@/services/collection-service";

export const metadata = { title: "Collection · Anamnesis" };

function todayText(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default async function CollectionPage({ params, searchParams }: PageProps<"/collections/[id]">) {
  const userId = await requireUserId();
  const { id } = await params;
  const query = await searchParams;
  const run = await runCollection(userId, id).catch((error) => {
    if (error instanceof AppError && error.code === "RESOURCE_NOT_FOUND") return null;
    throw error;
  });
  if (!run) notFound();
  const { spec, definitions, rows, missing, truncated } = run;
  const week = (typeof query.week === "string" ? weekStartOf(query.week) : null) ?? weekStartOf(todayText())!;
  const groupDef = spec.groupBy ? definitions.find((d) => d.name === spec.groupBy) : undefined;
  const dateDef = spec.dateBy ? definitions.find((d) => d.name === spec.dateBy) : undefined;

  return (
    <div className="mx-auto max-w-5xl">
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-text-muted">
        <Link href="/collections" className="hover:underline">Collections</Link> / {spec.name}
      </nav>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-semibold tracking-tight text-text">{spec.name}</h1>
          <p className="mt-1 text-sm text-text-muted">
            {rows.length} {rows.length === 1 ? "note" : "notes"}
            {spec.tag && <> · tagged #{spec.tag}</>}
            {spec.conditions.length > 0 && <> · {spec.conditions.length} {spec.conditions.length === 1 ? "condition" : "conditions"}</>}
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

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong px-4 py-10 text-center text-sm text-text-muted">No note matches this collection.</p>
      ) : spec.view === "board" ? (
        groupDef && <BoardView rows={rows} def={groupDef} />
      ) : spec.view === "week" ? (
        dateDef && <WeekView rows={rows} def={dateDef} start={week} collectionId={id} />
      ) : (
        <TableView rows={rows} spec={spec} definitions={definitions} />
      )}
    </div>
  );
}
