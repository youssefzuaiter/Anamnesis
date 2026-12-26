import type { ReactNode } from "react";

const BUTTON = "inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold transition-colors";
export const MAIN_BUTTON = `${BUTTON} bg-accent text-on-accent hover:bg-accent-hover`;
export const OTHER_BUTTON = `${BUTTON} border border-border-strong text-text hover:bg-surface-subtle`;

/** A page that has only something to say, and where to go from there. */
export function PageMessage({ title, text, actions, note, alert = false }: { title: string; text: ReactNode; actions: ReactNode; note?: ReactNode; alert?: boolean }) {
  return (
    <div role={alert ? "alert" : undefined} className="mx-auto flex w-full max-w-lg flex-col items-start gap-4 pt-10 sm:pt-20">
      <h1 className="text-2xl font-semibold tracking-tight text-text">{title}</h1>
      <p className="text-base text-text-muted">{text}</p>
      <div className="flex flex-wrap gap-2 pt-2">{actions}</div>
      {note && <p className="text-xs text-text-faint">{note}</p>}
    </div>
  );
}
