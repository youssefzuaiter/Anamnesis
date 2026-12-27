"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addSampleAction, setGuideHiddenAction } from "@/actions/guide";
import { SECONDARY } from "@/components/button-style";
import { RemoveSample } from "@/components/remove-sample";
import { useServerAction } from "@/components/use-server-action";
import type { SampleView } from "@/services/guide-service";

/** The first-run guide in Settings: show it again, and add or remove the sample data (ROADMAP item 83). */
export function GuideCard({ sample }: { sample: SampleView | null }) {
  const router = useRouter();
  const { pending, error, run } = useServerAction();
  const [message, setMessage] = useState("");
  const row = "flex flex-wrap items-center gap-x-5 gap-y-2.5";

  return (
    <section aria-labelledby="guide-title" className="flex flex-col gap-3.5 rounded-xl border border-border-subtle bg-surface p-4 text-sm">
      <h2 id="guide-title" className="font-semibold text-text">Guide and sample data</h2>
      <div className={row}>
        <div className="min-w-0 flex-[1_1_240px]">
          <p className="font-semibold text-text">Tour and first steps</p>
          <p className="text-[13px] text-text-muted">Show them on Today again.</p>
        </div>
        <button type="button" disabled={pending} onClick={() => run(() => setGuideHiddenAction(false), () => router.push("/?tour=1"))} className={SECONDARY}>Show again</button>
      </div>
      <div className={`${row} border-t border-border-subtle pt-3.5`}>
        <div className="min-w-0 flex-[1_1_240px]">
          <p className="font-semibold text-text">Sample data</p>
          <p className="text-[13px] text-text-muted">{sample ? `There now: ${sample.words}.` : "There is none now. It fits the areas chosen above, and is marked so you can tell it from yours."}</p>
        </div>
        {!sample?.area && (
          <button type="button" disabled={pending} onClick={() => run(addSampleAction, () => setMessage("Sample data added."))} className={SECONDARY}>
            {pending ? "Working…" : "Add sample data"}
          </button>
        )}
        {sample && <RemoveSample sample={sample} label={sample.area ? "Remove sample data" : "Remove"} className={SECONDARY} onRemoved={setMessage} />}
      </div>
      <p role="status" className="text-[13px] font-semibold text-accent-ink empty:hidden">{message}</p>
      {error && <p role="alert" className="text-[13px] font-semibold text-danger">{error}</p>}
    </section>
  );
}
