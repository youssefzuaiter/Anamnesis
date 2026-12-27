/**
 * FSRS-6 scheduling (ROADMAP item 86), beside the SM-2 of `spaced-repetition.ts`. A card has a memory: `stability`, the days until
 * recall falls to 90 %, and `difficulty`, from 1 to 10. Each answer moves both, by how likely the card was to be remembered on that day.
 * Pure. The formulas and the weights are the published ones (open-spaced-repetition, "The Algorithm", FSRS-6), checked in the tests
 * against the reference implementation's own expected values.
 */
import { dueAfter, MAX_INTERVAL_DAYS, scheduleReview, type CardState, type NextReview, type ReviewGrade } from "@/lib/spaced-repetition";

export const CARD_SCHEDULES = ["sm2", "fsrs"] as const;
export type CardSchedule = (typeof CARD_SCHEDULES)[number];

/** The stored value; SM-2 unless it is exactly "fsrs". */
export function parseCardSchedule(raw: unknown): CardSchedule {
  return raw === "fsrs" ? "fsrs" : "sm2";
}

export type Memory = { stability: number; difficulty: number };
export type FsrsCard = CardState & { stability: number | null; difficulty: number | null; lastReviewed: Date | null };

/** The default weights, fitted by the FSRS authors to many people's reviews. */
const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729,
  0.5425, 0.0912, 0.0658, 0.1542,
];
/** The share of cards that should still be remembered on the day they are due. At 90 %, the wait is the stability itself. */
const RETENTION = 0.9;
const FACTOR = RETENTION ** (-1 / W[20]) - 1;
const MIN_STABILITY = 0.001;

const RATING: Record<ReviewGrade, number> = { again: 1, hard: 2, good: 3, easy: 4 };

const clampDifficulty = (value: number) => Math.min(10, Math.max(1, value));
const firstDifficulty = (rating: number) => W[4] - Math.exp(W[5] * (rating - 1)) + 1;
/** What a good answer adds to the stability for each point of ease (11 - difficulty), at this chance of recall. */
const growth = (stability: number, recall: number) => Math.exp(W[8]) * stability ** -W[9] * (Math.exp((1 - recall) * W[10]) - 1);

/** The memory after an answer, `days` whole days after the last one. Null is a card never answered. */
export function nextMemory(memory: Memory | null, days: number, grade: ReviewGrade): Memory {
  const rating = RATING[grade];
  if (!memory) return { stability: W[rating - 1], difficulty: clampDifficulty(firstDifficulty(rating)) };

  const { stability, difficulty } = memory;
  let next: number;
  if (days < 1) {
    const change = Math.exp(W[17] * (rating - 3 + W[18])) * stability ** -W[19];
    next = stability * (grade === "again" ? change : Math.max(1, change));
  } else {
    const recall = (1 + (FACTOR * days) / stability) ** -W[20];
    if (grade === "again") {
      next = Math.min(
        W[11] * difficulty ** -W[12] * ((stability + 1) ** W[13] - 1) * Math.exp((1 - recall) * W[14]),
        stability / Math.exp(W[17] * W[18]),
      );
    } else {
      const bonus = grade === "hard" ? W[15] : grade === "easy" ? W[16] : 1;
      next = stability * (1 + (11 - difficulty) * growth(stability, recall) * bonus);
    }
  }

  const moved = difficulty - (W[6] * (rating - 3) * (10 - difficulty)) / 9;
  return {
    stability: Math.max(MIN_STABILITY, next),
    difficulty: clampDifficulty(W[7] * firstDifficulty(RATING.easy) + (1 - W[7]) * moved),
  };
}

/**
 * The memory of a card SM-2 has kept so far. Its interval is taken as its stability (SM-2 also aims at about 90 %), and the difficulty is
 * the one with which a good answer on the day it is due multiplies the interval by the card's ease, as SM-2 would. A card just failed has
 * no interval; it starts from what a new card failed is given.
 */
export function fromSm2(easeFactor: number, intervalDays: number): Memory {
  const stability = intervalDays > 0 ? intervalDays : W[0];
  return { stability, difficulty: clampDifficulty(11 - (easeFactor - 1) / growth(stability, RETENTION)) };
}

/** Whole days on the calendar, since a card is due at the start of a day: last night to this morning is one. Below 0 (a clock that was wrong) is read as today. */
function calendarDays(from: Date, to: Date): number {
  const day = (date: Date) => new Date(date).setHours(0, 0, 0, 0);
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/** The next review under FSRS. The SM-2 numbers are kept up beside it, so going back to SM-2 goes on from here (and Cram still orders by ease). */
export function scheduleFsrs(card: FsrsCard, grade: ReviewGrade, now: Date = new Date()): NextReview & Memory {
  const isNew = card.lastReviewed === null && card.intervalDays === 0;
  const memory =
    card.stability !== null && card.difficulty !== null
      ? { stability: card.stability, difficulty: card.difficulty }
      : isNew
        ? null
        : fromSm2(card.easeFactor, card.intervalDays);
  const next = nextMemory(memory, card.lastReviewed ? calendarDays(card.lastReviewed, now) : card.intervalDays, grade);
  const intervalDays = grade === "again" ? 0 : Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.round(next.stability)));
  const { easeFactor, repetitions } = scheduleReview(card, grade, now);
  return { easeFactor, repetitions, intervalDays, dueAt: dueAfter(now, intervalDays), ...next };
}
