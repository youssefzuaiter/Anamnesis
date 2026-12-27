import type { ReactNode } from "react";

/** A page with nothing on it yet: what the page is for, and the one way to begin. */
export function EmptyState({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3.5 rounded-xl border border-dashed border-control px-5 py-10 text-center sm:py-14">
      <h2 className="text-[17px] font-bold text-text">{title}</h2>
      <p className="max-w-[52ch] text-sm text-text-muted">{text}</p>
      {children}
    </div>
  );
}
