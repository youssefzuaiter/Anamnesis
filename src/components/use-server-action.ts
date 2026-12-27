"use client";

import { useRef, useState, useTransition } from "react";
import type { ApiResponse } from "@/lib/api-response";

/** Runs one server action at a time from a button: a second press while it is under way does nothing, and a failure is a message to show. */
export function useServerAction() {
  const busy = useRef(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run<T>(action: () => Promise<ApiResponse<T>>, done: (data: T) => void) {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const response = await action();
        if (response.success) done(response.data);
        else setError(response.error.message);
      } catch {
        setError("Could not reach the server. Try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  return { pending, error, run };
}
