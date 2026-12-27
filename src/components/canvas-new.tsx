"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createCanvasAction } from "@/actions/canvas";

export function CanvasNew({ compact = false, label = "+ New board" }: { compact?: boolean; label?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError("");
            try {
              const result = await createCanvasAction("Untitled board");
              if (result.success) router.push(`/canvas/${result.data.id}`);
              else setError(result.error.message);
            } catch {
              setError("Could not reach the server. Try again.");
            }
          })
        }
        className={`inline-flex min-h-11 items-center rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50 sm:min-h-9 ${compact ? "border border-dashed border-border-strong bg-surface text-text hover:bg-surface-subtle" : "bg-accent text-on-accent hover:bg-accent-hover"}`}
      >
        {label}
      </button>
      {error && (
        <span role="alert" className="mt-1 text-sm text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
