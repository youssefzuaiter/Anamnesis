import Link from "next/link";
import { requireUserId } from "@/lib/session";
import { listGraph } from "@/repositories/link-repository";
import { computeLayout } from "@/lib/graph-layout";
import { pickGraph } from "@/lib/graph-pick";
import { NoteGraph } from "@/components/note-graph";

export const metadata = { title: "Note graph · Anamnesis" };

export default async function NoteGraphPage() {
  const userId = await requireUserId();
  const { nodes, edges } = await listGraph(userId);
  const drawn = pickGraph(nodes, edges);

  return (
    <div className="mx-auto flex h-[calc(100vh-6rem)] max-w-5xl flex-col">
      <header className="mb-4">
        <Link
          href="/notes"
          className="text-sm text-text-muted transition-colors hover:text-text"
        >
          ← Notes
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-text">
          Note graph
        </h1>
        <p className="mt-1 text-sm text-text-muted">
          {nodes.length.toLocaleString("en-GB")} {nodes.length === 1 ? "note" : "notes"} ·{" "}
          {edges.length.toLocaleString("en-GB")} {edges.length === 1 ? "link" : "links"}. Drag a note
          to move it, click to open it.
        </p>
        {drawn.left > 0 && (
          <p role="note" className="mt-1 text-sm text-text-muted">
            Only the {drawn.nodes.length} notes with the most links are drawn. To see what one note is linked to, open it.
          </p>
        )}
      </header>

      {nodes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong px-4 py-10 text-center text-sm text-text-muted">
          No notes yet.
        </p>
      ) : (
        <NoteGraph nodes={drawn.nodes} edges={drawn.edges} layout={computeLayout(drawn.nodes, drawn.edges)} />
      )}
    </div>
  );
}
