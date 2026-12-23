import type { ReactNode } from "react";

/** The one look for "there is text that is not saved": while reading, in the editor, and on the new-note page. */
export function DraftNotice({
  label,
  children,
  actions,
  details,
  focusable = false,
}: {
  label: string;
  children: ReactNode;
  actions: ReactNode;
  /** Shown under the words and buttons, across the whole width. */
  details?: ReactNode;
  /** Lets the page move focus here when it appears in answer to something the person did. */
  focusable?: boolean;
}) {
  return (
    <section
      aria-label={label}
      tabIndex={focusable ? -1 : undefined}
      className="flex scroll-mt-4 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn print:hidden"
    >
      <p className="min-w-0 flex-1 basis-60 break-words">{children}</p>
      <div className="flex flex-wrap gap-2">{actions}</div>
      {details && <div className="w-full min-w-0">{details}</div>}
    </section>
  );
}

export function DraftButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-11 items-center rounded-lg border border-current px-3.5 text-sm font-semibold transition-colors hover:bg-surface disabled:opacity-60"
    >
      {children}
    </button>
  );
}
