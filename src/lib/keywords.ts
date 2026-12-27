/**
 * Searching by the words of a question, beside searching by its meaning (ROADMAP item 85). An embedding hardly tells E1047 from
 * E1074, or one person's name from another's; the words themselves do. Pure: the query is `searchWorkspaceWords` in `vector.ts`.
 */

export type Term = { word: string; strong: boolean };

/** More than this many words, and the question is described by its meaning anyway. */
export const MAX_TERMS = 12;
const MAX_WORD = 60;
const MAX_QUESTION = 2_000;

/** A code or a name says what the question is about, and must outweigh two ordinary words the answer does not use ("error", "mean"). */
const STRONG_WEIGHT = 3;
/** The share of the question's weight a text must hold. Under a half, what it does not say outweighs what it does. */
const MIN_COVERAGE = 0.5;

const STOP = new Set(
  (
    "a about above after again all also am an and any are as at be because been before being below between both but by can could did do " +
    "does doing down during each few for from further get got had has have having he her here hers him his how i if in into is it its just make " +
    "me more most my need no nor not now of off on once only or other our out over own please same say says she should so some such tell than " +
    "that the their them then there these they this those through to too under until up us very want was we were what when where which " +
    "while who whom why will with would you your s t re ve ll d m"
  ).split(" "),
);

/** The words worth looking for, each once, codes and names first when there are too many. */
export function questionTerms(question: string): Term[] {
  const terms = new Map<string, Term>();
  const text = question.slice(0, MAX_QUESTION).normalize("NFC");
  for (const match of text.matchAll(/[\p{L}\p{N}\p{M}]+(?:[-._/][\p{L}\p{N}\p{M}]+)*/gu)) {
    const word = match[0];
    const key = word.toLowerCase();
    if (word.length > MAX_WORD || STOP.has(key) || terms.has(key)) continue;
    const opens = /(^|[.?!:]\s*)$/.test(text.slice(Math.max(0, match.index - 8), match.index));
    terms.set(key, { word, strong: /\p{N}/u.test(word) || (!opens && /^\p{Lu}/u.test(word)) });
  }
  return [...terms.values()].sort((a, b) => Number(b.strong) - Number(a.strong)).slice(0, MAX_TERMS);
}

/** A word in more texts than this does not point at any of them. */
export function rareLimit(total: number): number {
  return Math.max(3, Math.floor(total / 10));
}

/**
 * Ranks the texts that hold enough of the question, best first. `counts` is how many of the `total` texts hold each word (lower case);
 * a word that is in none weighs the most, more than the rarest one found, so "the melting point of tungsten" is not answered with a text that only says "point".
 */
export function scoreByWords<T extends { id: string; matched: string[] }>(
  terms: Term[],
  counts: Map<string, number>,
  total: number,
  texts: T[],
): (T & { score: number })[] {
  const weights = new Map(
    terms.map(({ word, strong }) => {
      const found = counts.get(word.toLowerCase()) ?? 0;
      return [word.toLowerCase(), Math.log(1 + total / (found || 0.5)) * (strong ? STRONG_WEIGHT : 1)] as const;
    }),
  );
  const whole = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const limit = rareLimit(total);
  return texts
    .filter((text) => text.matched.some((word) => (counts.get(word) ?? 0) <= limit))
    .map((text) => ({ ...text, score: text.matched.reduce((sum, word) => sum + (weights.get(word) ?? 0), 0) / whole }))
    .filter((text) => text.score >= MIN_COVERAGE)
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
}

/** Reciprocal rank fusion: each list gives an id 1 / (60 + its place), so what both found leads. The first list wins a tie. */
export function fuse(lists: string[][], limit: number): string[] {
  const scores = new Map<string, number>();
  for (const list of lists) list.forEach((id, place) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + place)));
  return [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id);
}
