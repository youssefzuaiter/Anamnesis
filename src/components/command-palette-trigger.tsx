"use client";

import { Icon } from "@/components/icons";
import { useIsMac } from "@/components/use-is-mac";

const openPalette = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true }));

/** The phone's way into the palette, which has no ⌘K there: without it a page taken out of the menu could not be reached. */
export function CommandPaletteButton() {
  return (
    <button
      type="button"
      data-tour="search"
      aria-label="Search or jump to a page"
      onClick={openPalette}
      className="-mr-2 inline-flex size-11 items-center justify-center rounded-xl text-text-muted hover:bg-surface-subtle sm:hidden"
    >
      <Icon name="search" className="size-[22px]" />
    </button>
  );
}

export function CommandPaletteTrigger() {
  const isMac = useIsMac();

  return (
    <button
      type="button"
      data-tour="search"
      onClick={openPalette}
      className="flex min-h-10 w-full items-center gap-2.5 rounded-xl border border-control bg-surface px-3 text-left text-sm font-medium text-text-faint transition-colors hover:text-text-muted"
    >
      <Icon name="search" />
      <span className="flex-1 truncate">Jump to…</span>
      <kbd
        suppressHydrationWarning
        className="rounded-md border border-border-strong bg-surface-subtle px-1.5 font-sans text-xs font-semibold text-text-faint"
      >
        {isMac ? "⌘" : "Ctrl "}K
      </kbd>
    </button>
  );
}
