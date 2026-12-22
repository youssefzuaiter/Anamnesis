"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteCollectionAction } from "@/actions/collections";

/** Deleting a collection removes only the saved filter; no note is touched. */
export function CollectionDelete({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!window.confirm(`Delete the collection "${name}"? Your notes are not deleted.`)) return;
          setError(null);
          startTransition(async () => {
            const result = await deleteCollectionAction(id);
            if (!result.success) setError(result.error.message);
            else {
              router.push("/collections");
              router.refresh();
            }
          });
        }}
        className="inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-60 sm:min-h-9"
      >
        {pending ? "Deleting…" : "Delete"}
      </button>
      <span role="status" aria-live="polite" className="text-sm text-danger">{error}</span>
    </span>
  );
}
