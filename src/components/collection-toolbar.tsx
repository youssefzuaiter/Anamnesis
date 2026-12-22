"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CollectionSpec } from "@/lib/collection";
import { collectionHref, conditionText, type Shown } from "@/lib/collection-views";
import type { PropertyDefinitionLike } from "@/lib/note-properties";

const FIELD = "min-h-11 min-w-0 rounded-lg border border-control bg-surface px-2.5 text-base text-text sm:min-h-9 sm:text-sm";

/** What is shown right now: find, group, sort, and the collection's conditions, each of which can be put aside. It lives in the address; nothing is saved. */
export function CollectionToolbar({ id, shown, saved, kind, groupBy, definitions }: { id: string; shown: Shown; saved: CollectionSpec; kind: CollectionSpec["view"]; groupBy: string | null; definitions: PropertyDefinitionLike[] }) {
  const router = useRouter();
  const [q, setQ] = useState(shown.q ?? "");
  const without = shown.without ?? [];
  const go = (change: Partial<Shown>) => router.replace(collectionHref(id, { ...shown, ...change }), { scroll: false });
  const selects = definitions.filter((d) => d.type === "select");
  const sortable = definitions.filter((d) => d.type === "date" || d.type === "number");
  return (
    <div className="mb-4 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <form role="search" className="flex min-w-0 flex-1 basis-56 gap-2" onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() || null }); }}>
          <input type="search" aria-label="Find in this collection" placeholder="Find by title" value={q} maxLength={100} onChange={(e) => { setQ(e.target.value); if (e.target.value === "" && shown.q) go({ q: null }); }} className={`${FIELD} flex-1`} />
          <button type="submit" className="inline-flex min-h-11 items-center rounded-lg border border-border-strong px-3 text-sm font-semibold text-text hover:bg-surface-subtle sm:min-h-9">Find</button>
        </form>
        {kind === "board" && selects.length > 1 && (
          <label className="flex min-w-0 items-center gap-1.5 text-sm text-text-muted">
            Group by
            <select value={groupBy ?? ""} onChange={(e) => go({ group: e.target.value })} className={`${FIELD} max-w-40`}>
              {selects.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
            </select>
          </label>
        )}
        <label className="flex min-w-0 items-center gap-1.5 text-sm text-text-muted">
          Sort by
          <select value={shown.sort ?? ""} onChange={(e) => go({ sort: e.target.value || null })} className={`${FIELD} max-w-40`}>
            <option value="">Last edited</option>
            <option value="title">Title</option>
            {sortable.map((d) => <option key={d.name} value={`p:${d.name}`}>{d.name}</option>)}
          </select>
        </label>
      </div>
      {saved.conditions.length > 0 && (
        <ul aria-label="Conditions" className="flex flex-wrap items-center gap-2">
          {saved.conditions.map((c, i) => {
            const off = without.includes(i);
            return (
              <li key={i} className="max-w-full">
                <Link
                  href={collectionHref(id, { ...shown, without: off ? without.filter((n) => n !== i) : [...without, i] })}
                  replace
                  scroll={false}
                  aria-label={`${off ? "Put back" : "Leave out for now"}: ${conditionText(c)}`}
                  className={`inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border px-3 text-xs font-semibold sm:min-h-8 ${off ? "border-dashed border-border-strong text-text-muted" : "border-border-strong bg-surface text-text hover:bg-surface-subtle"}`}
                >
                  <span className={`truncate ${off ? "line-through" : ""}`}>{conditionText(c)}</span>
                  <span aria-hidden>{off ? "↺" : "×"}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
