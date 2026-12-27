"use client";

import Link from "next/link";
import { SECONDARY } from "@/components/button-style";
import { Icon } from "@/components/icons";
import { SampleChip } from "@/components/sample-chip";
import { PRACTICE_THINGS, practiceChecks } from "@/lib/guide";

/** The three things to try on the practice note, ticked as its text shows them done (ROADMAP item 83). */
export function PracticeCard({ text, unsaved = false }: { text: string; unsaved?: boolean }) {
  const checks = practiceChecks(text);
  const done = checks.every(Boolean);
  return (
    <section aria-labelledby="practice-title" className="flex flex-col gap-1.5 rounded-xl border border-border-strong p-4 text-sm print:hidden">
      <div className="flex items-center gap-3">
        <h2 id="practice-title" className="text-base font-bold text-text">Three small things to try</h2>
        <SampleChip />
      </div>
      <ul className="flex flex-col gap-1.5 sm:gap-0">
        {PRACTICE_THINGS.map((thing, i) => (
          <li key={thing} className="flex min-h-9 items-center gap-3">
            <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${checks[i] ? "border-accent bg-accent text-on-accent" : "border-control text-transparent"}`}>
              <Icon name="check" className="size-3.5" />
            </span>
            <span className={checks[i] ? "text-text-muted" : "text-text"}>{thing}{checks[i] && <span className="sr-only"> (done)</span>}</span>
          </li>
        ))}
      </ul>
      <div role="status" className="empty:hidden">
        {done && (
          <p className="rounded-xl bg-accent-soft px-3.5 py-2.5 text-text">
            <strong>You have it.</strong> Every note works like this.{unsaved && " Save it to tick this step on Today."}
          </p>
        )}
      </div>
      {done && !unsaved && <Link href="/" className={`${SECONDARY} mt-1 self-start`}>Back to Today</Link>}
    </section>
  );
}
