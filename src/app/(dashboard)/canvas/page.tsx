import Link from "next/link";
import { requireUserId } from "@/lib/session";
import { listCanvases } from "@/services/canvas-service";
import { CanvasNew } from "@/components/canvas-new";

export const metadata = { title: "Canvas · Anamnesis" };

export default async function CanvasListPage() {
  const userId = await requireUserId();
  const boards = await listCanvases(userId);
  return (
    <div className="mx-auto max-w-3xl">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text">Canvas</h1>
          <p className="mt-1 text-sm text-text-muted">
            {boards.length} {boards.length === 1 ? "board" : "boards"}: free-form boards where notes, tasks and images are cards joined by lines.
          </p>
        </div>
        <CanvasNew />
      </header>
      {boards.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong px-4 py-10 text-center text-sm text-text-muted">
          No boards yet. A board is a place to lay out what you are studying or planning: put a note, a task or an image on it as a card, and join cards with lines.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {boards.map((b) => (
            <li key={b.id}>
              <Link href={`/canvas/${b.id}`} className="flex items-baseline justify-between gap-3 rounded-xl border border-border-subtle bg-surface p-4 shadow-card transition-colors hover:border-border-strong">
                <span className="truncate font-semibold text-text">{b.name}</span>
                <span className="shrink-0 rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-text-muted">
                  {b.cards} {b.cards === 1 ? "card" : "cards"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
