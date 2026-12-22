import Link from "next/link";
import { notFound } from "next/navigation";
import { AppError } from "@/lib/api-response";
import { requireUserId } from "@/lib/session";
import { CollectionForm } from "@/components/collection-form";
import { getSpec } from "@/services/collection-service";
import { listDefinitions } from "@/services/note-property-service";

export const metadata = { title: "Edit collection · Anamnesis" };

export default async function EditCollectionPage({ params }: PageProps<"/collections/[id]/edit">) {
  const userId = await requireUserId();
  const { id } = await params;
  const found = await getSpec(userId, id).catch((error) => {
    if (error instanceof AppError && error.code === "RESOURCE_NOT_FOUND") return null;
    throw error;
  });
  if (!found) notFound();
  const definitions = await listDefinitions(userId);
  return (
    <div className="mx-auto max-w-3xl">
      <nav aria-label="Breadcrumb" className="mb-3 text-sm text-text-muted">
        <Link href="/collections" className="hover:underline">Collections</Link> /{" "}
        <Link href={`/collections/${id}`} className="hover:underline">{found.spec.name}</Link> / Edit
      </nav>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight text-text">Edit collection</h1>
      <CollectionForm definitions={definitions} id={found.id} initial={found.spec} />
    </div>
  );
}
