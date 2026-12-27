"use client";

import { useState } from "react";
import { keepSampleAction } from "@/actions/guide";
import { SECONDARY, TEXT } from "@/components/button-style";
import { RemoveSample } from "@/components/remove-sample";
import { SampleChip } from "@/components/sample-chip";
import { useServerAction } from "@/components/use-server-action";
import type { SampleView } from "@/services/guide-service";

const CARD = "flex flex-wrap items-center rounded-xl border border-border-subtle bg-surface text-sm shadow-card";

/** Says on Today that there is sample data, and asks once, after two weeks, whether it is still wanted. */
export function SampleStrip({ sample }: { sample: SampleView | null }) {
  const { pending, error, run } = useServerAction();
  const [message, setMessage] = useState("");

  return (
    <div className="flex flex-col gap-3 has-[>p:only-child:empty]:hidden">
      <p role="status" className="text-sm font-semibold text-accent-ink empty:hidden">{message}</p>
      {sample?.ask ? (
        <section aria-labelledby="tidy-title" className={`${CARD} gap-x-4 gap-y-2.5 p-4 sm:px-6`}>
          <div className="min-w-0 flex-[1_1_260px]">
            <h2 id="tidy-title" className="font-bold text-text">Do you still want the sample data?</h2>
            <p className="text-text-muted">You added it two weeks ago. This asks once, and nothing is removed unless you say so.</p>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => run(keepSampleAction, () => setMessage("Kept. You can remove it in Settings at any time."))}
            className={SECONDARY}
          >
            Keep it
          </button>
          <RemoveSample sample={sample} label="Remove it" className={SECONDARY} onRemoved={setMessage} />
          {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
        </section>
      ) : (
        sample && (
          <section aria-label="Sample data" className={`${CARD} gap-x-3 gap-y-1 py-1.5 pl-4 pr-2`}>
            <SampleChip />
            <p className="min-w-0 flex-[1_1_200px] text-text-muted">{sample.words} to look around with.</p>
            <RemoveSample sample={sample} label="Remove it" className={TEXT} onRemoved={setMessage} />
          </section>
        )
      )}
    </div>
  );
}
