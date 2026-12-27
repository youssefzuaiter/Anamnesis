import Link from "next/link";
import { requireUserId } from "@/lib/session";
import { EmptyState } from "@/components/empty-state";
import { PRIMARY } from "@/components/button-style";
import { listCollections } from "@/services/collection-service";

export const metadata = { title: "Collections · Anamnesis" };

const VIEW_WORD = { table: "Table", board: "Board", week: "Week" } as const;

export default async function CollectionsPage() {
  const userId = await requireUserId();
  const collections = await listCollections(userId);
  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text">Collections</h1>
          <p className="mt-1 text-sm text-text-muted">
            {collections.length} {collections.length === 1 ? "collection" : "collections"}: saved filters over your notes, by tag and property.
          </p>
        </div>
        <Link href="/collections/new" className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover sm:min-h-9">
          New collection
        </Link>
      </header>
      {collections.length === 0 ? (
        <EmptyState title="No collections yet" text="A collection keeps a filter, such as every note tagged paper, and shows it as a table, a board or a week.">
          <Link href="/collections/new" className={PRIMARY}>Make a collection</Link>
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {collections.map((c) => (
            <li key={c.id}>
              <Link href={`/collections/${c.id}`} className="flex items-baseline justify-between gap-3 rounded-xl border border-border-subtle bg-surface p-4 shadow-card transition-colors hover:border-border-strong">
                <span className="truncate font-semibold text-text">{c.name}</span>
                <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-text-muted">{VIEW_WORD[c.view]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
