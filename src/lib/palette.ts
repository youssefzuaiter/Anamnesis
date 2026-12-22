// The six tones the app uses to tell things apart (ROADMAP item 71). Pure: no React, no Prisma.
// A tone is a fill, a text colour and an edge, defined once per theme in globals.css as `--tone-<name>-bg|ink|edge`
// (every text pair measured at 4.5:1 or more, every edge at 3:1 or more). A tone is always shown beside a word, never alone.

export const TONES = ["gray", "teal", "blue", "amber", "red", "plum"] as const;
export type Tone = (typeof TONES)[number];

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

/** `"none"` and `null` both mean no tone picked. */
export function checkTone(raw: unknown): Checked<Tone | null> {
  if (raw === null || raw === "none") return { ok: true, value: null };
  if (typeof raw === "string" && (TONES as readonly string[]).includes(raw)) return { ok: true, value: raw as Tone };
  return { ok: false, message: "That is not a colour." };
}

const BY_KIND: Record<string, Tone> = { note: "teal", task: "blue", image: "plum", text: "amber" };

/** A card's tone: the one picked, else the one its kind has. */
export function kindTone(kind: string, picked: Tone | null): Tone {
  return picked ?? BY_KIND[kind] ?? "gray";
}

/** A select option's tone is its place in the property's list, wrapping round the six; an option not in the list has none. */
export function optionTone(options: readonly string[], value: string): Tone | null {
  const at = options.indexOf(value);
  return at < 0 ? null : TONES[at % TONES.length];
}

const DAY_MS = 86_400_000;
function dayNumber(date: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const back = new Date(ms);
  // Reject a day that rolled over (02-30 becomes 03-02).
  if (back.getUTCMonth() !== Number(match[2]) - 1 || back.getUTCDate() !== Number(match[3])) return null;
  return Math.floor(ms / DAY_MS);
}

export type DueTone = "over" | "soon" | "none";

/** A date before today is overdue, today and the next two days are soon, any other (or unreadable) date is plain. Whole days, `yyyy-mm-dd`. */
export function dueTone(date: string, today: string): DueTone {
  const due = dayNumber(date);
  const now = dayNumber(today);
  if (due === null || now === null) return "none";
  if (due < now) return "over";
  return due - now <= 2 ? "soon" : "none";
}

/** Inline style for a tone, from the stylesheet's variables, so no colour value lives in a component. */
export function toneVars(tone: Tone): { backgroundColor: string; color: string; borderColor: string } {
  return { backgroundColor: `var(--tone-${tone}-bg)`, color: `var(--tone-${tone}-ink)`, borderColor: `var(--tone-${tone}-edge)` };
}
