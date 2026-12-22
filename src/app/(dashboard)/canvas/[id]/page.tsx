import Link from "next/link";
import { notFound } from "next/navigation";
import { AppError } from "@/lib/api-response";
import { requireUserId } from "@/lib/session";
import { getCanvas, listCanvases } from "@/services/canvas-service";
import { CanvasBoard } from "@/components/canvas-board";
import { CanvasNew } from "@/components/canvas-new";

export const metadata = { title: "Canvas · Anamnesis" };

export default async function CanvasPage({ params }: PageProps<"/canvas/[id]">) {
  const userId = await requireUserId();
  const { id } = await params;
  const board = await getCanvas(userId, id).catch((error) => {
    if (error instanceof AppError && error.code === "RESOURCE_NOT_FOUND") return null;
    throw error;
  });
  if (!board) notFound();
  const boards = await listCanvases(userId);
  return (
    <div className="mx-auto max-w-7xl">
      <nav aria-label="Boards" className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/canvas" className="mr-1 text-sm font-semibold text-text-muted hover:underline">
          Boards
        </Link>
        {boards.map((b) => (
          <Link key={b.id} href={`/canvas/${b.id}`} aria-current={b.id === id ? "page" : undefined} className={`inline-flex min-h-11 max-w-56 items-center truncate rounded-lg border px-3.5 text-sm font-semibold sm:min-h-9 ${b.id === id ? "border-accent bg-accent text-on-accent" : "border-border-strong bg-surface text-text hover:bg-surface-subtle"}`}>
            <span className="truncate">{b.name}</span>
          </Link>
        ))}
        <CanvasNew compact />
      </nav>
      <CanvasBoard key={board.id} initial={board} />
    </div>
  );
}
