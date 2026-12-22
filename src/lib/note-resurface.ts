// Notes that come back on a schedule (ROADMAP item 67). Pure: no Prisma, no clock of its own. A note someone asked to see again is shown after one
// day, then three, a week, and so on, each time they say they have seen it; the gaps widen like a flashcard's, but a note has no right or
// wrong answer, so there is no grade, only "Got it" (the next gap), "Tomorrow" (the same gap again, a day later) and "Stop".

export const LADDER_DAYS = [1, 3, 7, 14, 30, 60, 120, 240] as const;
const LAST = LADDER_DAYS.length - 1;

const clamp = (step: number) => (Number.isInteger(step) ? Math.min(Math.max(step, 0), LAST) : 0);

function addDays(from: Date, days: number): Date {
  const next = new Date(from);
  next.setDate(next.getDate() + days); // calendar days: the time of day survives a change of clocks
  return next;
}

/** When a note at `step` is next due, counted from `from`. */
export const dueAfter = (step: number, from: Date): Date => addDays(from, LADDER_DAYS[clamp(step)]);

/** The step after one. The last step repeats. */
export const advanceStep = (step: number): number => clamp(clamp(step) + 1);

/** "Tomorrow": the note stays on its step and comes back a day later. */
export const snoozeUntil = (from: Date): Date => addDays(from, 1);

export const isDue = (nextAt: Date, now: Date): boolean => nextAt.getTime() <= now.getTime();

/** What happens after the note is marked as seen, said for the step it is on now. */
export function sayWhen(step: number): string {
  const s = clamp(step);
  const days = LADDER_DAYS[s];
  if (s === 0) return "Comes back tomorrow";
  return s === LAST ? `Then in ${days} days, and again after that` : `Then in ${days} days`;
}
