import Link from "next/link";
import { requireUserId } from "@/lib/session";
import { CollectionForm } from "@/components/collection-form";
import { listDefinitions } from "@/services/note-property-service";

export const metadata = { title: "New collection · Anamnesis" };

export default async function NewCollectionPage() {
  const userId = await requireUserId();
  const definitions = await listDefinitions(userId);
  return (
    <div className="mx-auto max-w-3xl">
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-text-muted">
        <Link href="/collections" className="hover:underline">Collections</Link> / New
      </nav>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-text">New collection</h1>
      <CollectionForm definitions={definitions} />
    </div>
  );
}
