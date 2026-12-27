"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PRIMARY, SECONDARY, TEXT } from "@/components/button-style";
import { useIsMac } from "@/components/use-is-mac";

/** `at` is the `data-tour` name of what a stop talks about; a phone and a desktop each show their own element with it. */
const STOPS: { at: string; title: string; text: string }[] = [
  { at: "capture", title: "Capture", text: "Write anything here and save it as a note or a task. You can sort it out later." },
  { at: "/notes", title: "Notes", text: "Your notes live here. Type [[ in one to link it to another." },
  { at: "/tasks", title: "Tasks", text: "Tasks with a date come back on Today, and you can give them a time in the calendar." },
  { at: "search", title: "Search or jump", text: "Finds any page, note or task by its words." },
  { at: "assistant", title: "Assistant", text: "Ask about your own notes. It runs on this computer, and it asks you before it changes anything." },
];

/** The five-stop tour of Today, shown while the address says `?tour=1` (ROADMAP item 83). It outlines the real controls and blocks nothing. */
export function GuideTour() {
  const router = useRouter();
  const isMac = useIsMac();
  const card = useRef<HTMLElement>(null);
  const [at, setAt] = useState(0);
  const stop = STOPS[at];
  const last = at === STOPS.length - 1;

  useEffect(() => card.current?.focus({ preventScroll: true }), []);

  // An attribute rather than a style element: the page's content policy allows no inline styles without its nonce.
  useLayoutEffect(() => {
    const targets = [...document.querySelectorAll<HTMLElement>(`[data-tour="${stop.at}"]`)];
    for (const target of targets) target.setAttribute("data-tour-lit", "");
    targets.find((target) => target.getClientRects().length > 0)?.scrollIntoView({ block: "center" });
    return () => targets.forEach((target) => target.removeAttribute("data-tour-lit"));
  }, [stop]);

  const end = () => router.replace("/", { scroll: false });

  let more: ReactNode = null;
  if (stop.at === "search")
    more = (
      <>
        <span className="hidden sm:inline" suppressHydrationWarning> On a keyboard, press {isMac ? "⌘K" : "Ctrl K"} anywhere.</span>
        <span className="sm:hidden"> On a phone, it is the button at the top.</span>
      </>
    );

  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label="Tour"
      onKeyDown={(event) => {
        if (event.key === "Escape") end();
      }}
      className="fixed inset-x-3 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-30 flex flex-col gap-2 rounded-xl border-2 border-accent bg-surface p-4 text-sm shadow-card outline-none print:hidden sm:bottom-6 sm:left-60 sm:right-0 sm:mx-auto sm:w-[min(560px,calc(100%-17rem))]"
    >
      <div aria-live="polite" className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-bold text-text">{stop.title}</h2>
          <span className="ml-auto text-[13px] tabular-nums text-text-muted">{at + 1} of {STOPS.length}</span>
        </div>
        <p className="text-text-muted">{stop.text}{more}</p>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={end} className={`${TEXT} mr-auto !pl-0`}>End tour</button>
        {at > 0 && <button type="button" onClick={() => setAt(at - 1)} className={SECONDARY}>Back</button>}
        <button type="button" onClick={() => (last ? end() : setAt(at + 1))} className={PRIMARY}>{last ? "Done" : "Next"}</button>
      </div>
    </section>
  );
}
