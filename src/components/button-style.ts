/** The app's three button looks at a size a thumb can press, for pages that use them side by side. */
const BASE = "inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-60";
export const PRIMARY = `${BASE} bg-accent text-on-accent hover:bg-accent-hover`;
export const SECONDARY = `${BASE} border border-border-strong bg-surface text-text hover:bg-surface-subtle`;
export const DANGER = `${BASE} bg-danger text-surface hover:opacity-90`;
export const TEXT = "inline-flex min-h-11 items-center px-2 text-sm font-semibold text-accent-ink hover:underline disabled:opacity-60";
