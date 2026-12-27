"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { openPracticeAction, setGuideHiddenAction } from "@/actions/guide";
import { useDock } from "@/components/assistant-dock";
import { SECONDARY, TEXT } from "@/components/button-style";
import { Icon } from "@/components/icons";
import { useServerAction } from "@/components/use-server-action";
import type { Step, StepId } from "@/lib/guide";

const CARD = "rounded-xl border border-border-subtle bg-surface shadow-card";
/** Where a step is done. The practice note and the assistant are opened, not linked to. */
const PLACES: Partial<Record<StepId, string>> = { note: "/notes/new", task: "/tasks", card: "/cards", plan: "/plan" };

function Dot({ done }: { done: boolean }) {
  return (
    <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${done ? "border-accent bg-accent text-on-accent" : "border-control text-transparent"}`}>
      <Icon name="check" className="size-3.5" />
    </span>
  );
}

/** The five first steps on Today (ROADMAP item 83). `steps` is null once the list is hidden; the component stays, to say so. */
export function FirstSteps({ steps }: { steps: Step[] | null }) {
  const router = useRouter();
  const { setOpen } = useDock();
  const { pending, error, run } = useServerAction();
  const [message, setMessage] = useState("");

  const hide = (text: string) => run(() => setGuideHiddenAction(true), () => setMessage(text));
  const problem = error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>;

  if (!steps) return <p role="status" className="text-sm font-semibold text-accent-ink empty:hidden">{message}</p>;

  const done = steps.filter((step) => step.done).length;
  if (done === steps.length) {
    return (
      <section aria-label="First steps" className={`${CARD} flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-sm`}>
        <Dot done />
        <p className="min-w-0 flex-[1_1_220px] text-text-muted">
          <strong className="text-text">That is the basics.</strong> This list closes for good now. The tour stays in Settings.
        </p>
        <button type="button" disabled={pending} onClick={() => hide("")} className={SECONDARY}>Close</button>
        {problem}
      </section>
    );
  }

  return (
    <section aria-labelledby="first-steps-title" className={`${CARD} flex flex-col gap-3 p-4 text-sm sm:px-6 sm:py-5`}>
      <div className="flex flex-wrap items-center gap-x-3">
        <h2 id="first-steps-title" className="text-base font-bold text-text">First steps</h2>
        <span className="tabular-nums text-text-muted">{done} of {steps.length}</span>
        <span className="ml-auto flex">
          <Link href="/?tour=1" scroll={false} className={TEXT}>Take the tour</Link>
          <button type="button" disabled={pending} onClick={() => hide("Hidden. Settings can show it again.")} className={TEXT}>Hide</button>
        </span>
      </div>
      <div role="progressbar" aria-label="First steps done" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} className="h-2 overflow-hidden rounded-full bg-surface-subtle">
        <div className="h-full rounded-full bg-accent" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ol className="flex flex-col">
        {steps.map((step) => {
          const place = PLACES[step.id];
          const open = () =>
            step.id === "ask" ? setOpen(true) : run(openPracticeAction, ({ noteId }) => router.push(`/notes/${noteId}`));
          return (
            <li key={step.id} className="flex items-center gap-3.5 border-t border-border-subtle py-2">
              <Dot done={step.done} />
              <div className="min-w-0 flex-1">
                <p className={`font-semibold ${step.done ? "text-text-muted" : "text-text"}`}>{step.title}</p>
                <p className="text-[13px] text-text-muted">{step.hint}</p>
              </div>
              {step.done ? (
                <span className="text-[13px] font-semibold text-accent-ink">Done</span>
              ) : place ? (
                <Link href={place} aria-label={`${step.act}: ${step.title}`} className={SECONDARY}>{step.act}</Link>
              ) : (
                <button type="button" disabled={pending} onClick={open} aria-label={`${step.act}: ${step.title}`} className={SECONDARY}>{step.act}</button>
              )}
            </li>
          );
        })}
      </ol>
      {problem}
    </section>
  );
}
