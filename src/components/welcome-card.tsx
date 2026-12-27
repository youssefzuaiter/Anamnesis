"use client";

import { useId, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { startGuideAction } from "@/actions/guide";
import { PRIMARY, SECONDARY } from "@/components/button-style";
import { Icon, type IconName } from "@/components/icons";
import { useServerAction } from "@/components/use-server-action";
import type { Areas } from "@/lib/areas";

const AREAS: [Areas, string][] = [["school", "School"], ["work", "Work"], ["both", "Both"]];
const INTRO: Record<Areas, string> = {
  school: "One psychology course",
  work: "A small product launch",
  both: "A psychology course and a small product launch",
};

function Way({ icon, title, main = false, children }: { icon: IconName; title: string; main?: boolean; children: ReactNode }) {
  return (
    <div className={`flex flex-col gap-3 rounded-xl p-4 text-sm sm:p-5 ${main ? "border-2 border-accent" : "border border-border-strong"}`}>
      <h3 className="flex items-center gap-2.5 text-[17px] font-bold text-text">
        <Icon name={icon} className={`size-[22px] ${main ? "text-accent-ink" : "text-text-muted"}`} />
        {title}
      </h3>
      {children}
    </div>
  );
}

/** What a new account sees first on Today: what it is for, and how to start (ROADMAP item 83). */
export function WelcomeCard({ name, offers }: { name: string; offers: Record<Areas, string[]> }) {
  const id = useId();
  const router = useRouter();
  const { pending, error, run } = useServerAction();
  const [area, setArea] = useState<Areas>("school");

  const start = (withSample: boolean, next: string) => run(() => startGuideAction({ area, withSample }), () => router.push(next));

  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-5 rounded-xl border border-border-subtle bg-surface p-5 shadow-card sm:gap-6 sm:p-9">
      <div>
        <h1 id={`${id}-h`} className="break-words text-2xl font-bold leading-tight text-text sm:text-[28px]">Welcome, {name}</h1>
        <p className="mt-1.5 text-[15px] text-text-muted">
          Your workspace is empty and private to this server. Two quick choices, and you can change both later in Settings.
        </p>
      </div>

      <div className="flex flex-col items-start gap-2.5">
        <h2 id={`${id}-use`} className="text-[15px] font-bold text-text">What will you use it for?</h2>
        <div role="group" aria-labelledby={`${id}-use`} className="flex gap-1 rounded-xl bg-surface-subtle p-1">
          {AREAS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={area === value}
              disabled={pending}
              onClick={() => setArea(value)}
              className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${area === value ? "bg-accent text-on-accent" : "text-text-muted hover:bg-surface-hover"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-[15px] font-bold text-text">How do you want to start?</h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Way icon="box" title="With sample data" main>
            <p className="text-text-muted">{INTRO[area]}, so the main pages have something to show. Remove it whenever you like.</p>
            <ul className="flex flex-col gap-1">
              {offers[area].map((line) => (
                <li key={line} className="flex items-center gap-2 text-text">
                  <Icon name="check" className="size-4 shrink-0 text-accent-ink" />
                  {line}
                </li>
              ))}
            </ul>
            <button type="button" disabled={pending} onClick={() => start(true, "/?tour=1")} className={`${PRIMARY} mt-auto`}>
              {pending ? "Starting…" : "Add sample data"}
            </button>
          </Way>
          <Way icon="pen" title="Empty">
            <p className="text-text-muted">Nothing is added. The short list of first steps still shows on Today.</p>
            <button type="button" disabled={pending} onClick={() => start(false, "/?tour=1")} className={`${SECONDARY} mt-auto`}>Start empty</button>
          </Way>
          <Way icon="export" title="Bring your notes">
            <p className="text-text-muted">From Obsidian, Notion or Markdown files. Links between your notes keep working. Nothing else is added.</p>
            <button type="button" disabled={pending} onClick={() => start(false, "/notes/import")} className={`${SECONDARY} mt-auto`}>Choose what to import</button>
          </Way>
        </div>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
    </section>
  );
}
