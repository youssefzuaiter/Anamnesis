"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ApiResponse } from "@/lib/api-response";

export type Choice<T extends string> = { value: T; title: string; text: string };

/** One setting with a few answers, each explained. It saves on change, and goes back to the last answer if the save fails. */
export function ChoiceCard<T extends string>({ id, title, intro, choices, initial, save, footer, columns }: {
  id?: string;
  title: string;
  intro: string;
  choices: Choice<T>[];
  initial: T;
  save: (value: T) => Promise<ApiResponse<unknown>>;
  footer: string;
  columns: string;
}) {
  const router = useRouter();
  const name = useId();
  const busy = useRef(false);
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<T>(initial);
  const [status, setStatus] = useState("");
  const [error, setError] = useState<string | null>(null);

  function choose(value: T) {
    if (busy.current || value === chosen) return;
    busy.current = true;
    const previous = chosen;
    setChosen(value);
    setError(null);
    setStatus("");
    startTransition(async () => {
      try {
        const response = await save(value);
        if (!response.success) {
          setChosen(previous);
          setError(response.error.message);
          return;
        }
        setStatus("Saved.");
        router.refresh();
      } catch {
        setChosen(previous);
        setError("Could not reach the server. Try again.");
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <section aria-labelledby={`${name}-h`} id={id} className="rounded-xl border border-border-subtle bg-surface p-4">
      <h2 id={`${name}-h`} className="text-sm font-semibold text-text">{title}</h2>
      <p className="mt-1 text-[13px] text-text-muted">{intro}</p>
      <fieldset className={`mt-3 grid gap-3 ${columns}`} disabled={pending}>
        <legend className="sr-only">{title}</legend>
        {choices.map((choice) => (
          <label key={choice.value} className={`flex min-h-11 cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 ${chosen === choice.value ? "border-2 border-accent bg-accent-soft" : "border-border-strong bg-surface hover:bg-surface-subtle"}`}>
            <span className="flex items-center gap-2 text-sm font-semibold text-text">
              <input type="radio" name={name} value={choice.value} checked={chosen === choice.value} onChange={() => choose(choice.value)} className="h-4 w-4 accent-[var(--accent)]" />
              {choice.title}
            </span>
            <span className="text-[13px] text-text-muted">{choice.text}</span>
          </label>
        ))}
      </fieldset>
      <p className="mt-3 text-xs text-text-muted">{footer}</p>
      <p role="status" className="mt-2 text-[13px] text-text-muted empty:hidden">{status}</p>
      {error && <p role="alert" className="mt-2 text-[13px] font-semibold text-danger">{error}</p>}
    </section>
  );
}
