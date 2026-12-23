import type { ReactNode } from "react";

/** The one look for "there is unsaved text": while reading, in the editor, and on the new-note page. */
export function DraftNotice({ label, children, actions }: { label: string; children: ReactNode; actions: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn print:hidden"
    >
      <p className="min-w-0 flex-1 basis-60 break-words">{children}</p>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </section>
  );
}

export function DraftButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-11 items-center rounded-lg border border-current px-3.5 text-sm font-semibold transition-colors hover:bg-surface"
    >
      {children}
    </button>
  );
}
