"use client";

import { useState, type Ref } from "react";
import { PRIMARY, SECONDARY } from "@/components/button-style";
import { Icon } from "@/components/icons";
import { useMenuState } from "@/components/menu-provider";
import { useIsMac } from "@/components/use-is-mac";
import { navGroupsFor } from "@/lib/areas";
import { CAN_HIDE, menuCount, onlyEssentials, showEverything } from "@/lib/menu";

/**
 * "Edit your menu" (ROADMAP item 84). A native <dialog>, like the phone's More sheet. It sits beside the sidebar, and on a phone above the bar,
 * because the menu itself is the preview.
 */
export function MenuEditor({ ref, empty }: { ref: Ref<HTMLDialogElement>; empty: string[] }) {
  const { areas, hidden, setHidden, error } = useMenuState();
  const isMac = useIsMac();
  const [said, setSaid] = useState("");
  const count = menuCount(areas, hidden);
  const groups = navGroupsFor(areas)
    .map((group) => ({ ...group, items: group.items.filter((item) => CAN_HIDE.includes(item.href)) }))
    .filter((group) => group.items.length > 0);
  const emptyShown = groups.flatMap((group) => group.items.map((item) => item.href)).filter((href) => empty.includes(href) && !hidden.includes(href));

  function change(next: string[], message = "") {
    setHidden(next);
    setSaid(message);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="menu-editor-title"
      onClose={() => setSaid("")}
      onClick={(event) => {
        // A click that lands on the <dialog> itself is on the backdrop.
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      onKeyDown={(event) => {
        // The palette would open behind this; it says it can be opened, so make room for it.
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") event.currentTarget.close();
      }}
      className="inset-x-0 bottom-[calc(3.5rem+1px+env(safe-area-inset-bottom))] top-14 m-0 h-auto max-h-none w-full max-w-none overflow-hidden rounded-t-2xl border border-border-strong bg-surface p-0 text-text shadow-card backdrop:bg-black/20 sm:bottom-auto sm:left-[15.75rem] sm:right-auto sm:top-4 sm:max-h-[calc(100dvh-2rem)] sm:w-[min(37.5rem,calc(100vw-16.75rem))] sm:rounded-2xl"
    >
      <div className="flex h-full max-h-[inherit] flex-col text-sm">
        <div className="flex items-center gap-3 pb-1 pl-5 pr-2 pt-2 sm:pl-6 sm:pr-4 sm:pt-4">
          <h2 id="menu-editor-title" className="flex-1 text-lg font-bold">Edit your menu</h2>
          <button type="button" aria-label="Close" onClick={(event) => event.currentTarget.closest("dialog")?.close()} className="inline-flex size-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-subtle">
            <Icon name="close" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-4 sm:px-6">
          <p className="text-text-muted">
            Untick the pages you do not use. The menu changes as you go, here and on your other devices.
            <span className="sm:hidden"> The first four stay in the bar below; the rest are under More.</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => change(onlyEssentials(areas, hidden), "Only the essentials are shown.")} className={SECONDARY}>Only the essentials</button>
            {emptyShown.length > 0 && (
              <button type="button" onClick={() => change([...hidden, ...emptyShown], "Pages with nothing in them are hidden.")} className={SECONDARY}>
                {emptyShown.length === 1 ? "Hide the empty page" : `Hide the ${emptyShown.length} empty pages`}
              </button>
            )}
            {count.hidden > 0 && <button type="button" onClick={() => change(showEverything(areas, hidden), "Every page is shown.")} className={SECONDARY}>Show all</button>}
          </div>
          <div className="columns-[15rem] gap-5">
            {groups.map((group) => (
              <fieldset key={group.label} className="mb-3 break-inside-avoid">
                <legend className="pb-1 text-xs font-semibold text-text-faint">{group.label}</legend>
                {group.items.map((item) => {
                  const shown = !hidden.includes(item.href);
                  return (
                    <label key={item.href} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg font-medium hover:bg-surface-subtle">
                      <input
                        type="checkbox"
                        checked={shown}
                        onChange={() => change(shown ? [...hidden, item.href] : hidden.filter((href) => href !== item.href))}
                        className="size-5 shrink-0 accent-[var(--accent)]"
                      />
                      <Icon name={item.icon} />
                      <span>{item.label}</span>
                      {empty.includes(item.href) && <span className="ml-auto pr-1 text-xs text-text-faint">nothing in it yet</span>}
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </div>
          <p className="text-[13px] text-text-muted">
            Today and Settings always stay. Nothing is deleted: a hidden page still opens from{" "}
            <span className="hidden sm:inline" suppressHydrationWarning>{isMac ? "⌘K" : "Ctrl K"}</span>
            <span className="sm:hidden">the search button at the top</span> and from links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border-subtle px-5 py-2.5 sm:px-6 sm:py-3">
          <div className="min-w-0 flex-1">
            <p role="status" className="tabular-nums text-text-muted">
              {said && <span className="font-semibold text-accent-ink">{said} </span>}
              {count.shown} of {count.total} pages shown
            </p>
            {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
          </div>
          <button type="button" onClick={(event) => event.currentTarget.closest("dialog")?.close()} className={PRIMARY}>Done</button>
        </div>
      </div>
    </dialog>
  );
}
