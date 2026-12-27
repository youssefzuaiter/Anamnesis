"use client";

import { useId, useRef, useState } from "react";
import { removeSampleAction } from "@/actions/guide";
import { DANGER, SECONDARY } from "@/components/button-style";
import { useServerAction } from "@/components/use-server-action";
import type { SampleView } from "@/services/guide-service";

/** The button that takes the sample data away, and the question before it does. */
export function RemoveSample({ sample, label, className, onRemoved }: { sample: SampleView; label: string; className: string; onRemoved: (message: string) => void }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { pending, error, run } = useServerAction();
  const [keep, setKeep] = useState(true);
  const { edited, editedOne, words } = sample;

  const remove = () =>
    run(
      () => removeSampleAction(keep),
      ({ kept }) => {
        dialog.current?.close();
        onRemoved(kept > 0 ? `Sample data removed. ${kept} ${kept === 1 ? "item is" : "items are"} yours now.` : "Sample data removed.");
      },
    );

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={className}>{label}</button>
      <dialog
        ref={dialog}
        aria-labelledby={`${id}-h`}
        className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-border-subtle bg-surface p-0 text-text shadow-card backdrop:bg-black/50"
      >
        <div className="flex flex-col gap-3.5 p-5 text-sm sm:p-7">
          <h2 id={`${id}-h`} className="text-lg font-bold">Remove the sample data?</h2>
          <p className="text-text-muted">This removes {words}. This cannot be undone, but you can add a fresh set in Settings.</p>
          <p className="rounded-xl bg-accent-soft px-3.5 py-3"><strong>Yours stays.</strong> Anything you made is not touched.</p>
          {edited > 0 && (
            <label className="flex min-h-11 cursor-pointer items-start gap-3">
              <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} className="mt-0.5 size-5 shrink-0" />
              <span className="min-w-0 break-words">
                <strong className="block">{editedOne ? `Keep the sample ${editedOne.kind} you edited` : `Keep the ${edited} sample items you edited`}</strong>
                <span className="text-text-muted">{editedOne ? `“${editedOne.title}” becomes yours.` : "They become yours."}</span>
              </span>
            </label>
          )}
          {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2.5">
            <button type="button" onClick={() => dialog.current?.close()} className={SECONDARY}>Cancel</button>
            <button type="button" disabled={pending} onClick={remove} className={DANGER}>{pending ? "Removing…" : "Remove sample data"}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
