/** The choice of flashcard schedule (ROADMAP item 86) against a real Postgres: whose it is, what a grade stores under each, and the way there and back. */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { fromSm2, nextMemory } from "@/lib/fsrs";
import { getCardSchedule, setCardSchedule } from "@/repositories/profile-repository";
import { reviewCard } from "@/services/flashcard-service";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `sched-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const mature = (userId: string) =>
  prisma.flashcard.create({ data: { userId, question: "Q", answer: "A", easeFactor: 2.2, intervalDays: 30, repetitions: 4, lastReviewed: daysAgo(30), dueAt: daysAgo(0) } });
const row = (id: string) => prisma.flashcard.findUniqueOrThrow({ where: { id } });

test("an account that never chose has the classic schedule, and reading makes no profile", async () => {
  const me = await newUser();
  assert.equal(await getCardSchedule(me), "sm2");
  assert.equal(await prisma.userProfile.count({ where: { userId: me } }), 0);
});

test("the choice is the account's own, leaves the rest of the profile alone, and changes no card", async () => {
  const [me, other] = [await newUser(), await newUser()];
  await prisma.userProfile.create({ data: { userId: me, university: "Mine", areas: "both" } });
  const card = await mature(me);
  await setCardSchedule(me, "fsrs");
  assert.deepEqual([await getCardSchedule(me), await getCardSchedule(other)], ["fsrs", "sm2"]);
  const profile = await prisma.userProfile.findUniqueOrThrow({ where: { userId: me } });
  assert.deepEqual([profile.university, profile.areas], ["Mine", "both"]);
  assert.deepEqual(await row(card.id), card, "no due date moves until the card is graded");
});

test("under the classic schedule a grade is what it always was, and keeps no memory", async () => {
  const me = await newUser();
  const card = await mature(me);
  await reviewCard(me, card.id, "good");
  const next = await row(card.id);
  assert.deepEqual([next.intervalDays, next.repetitions, next.easeFactor, next.stability, next.difficulty], [66, 5, 2.2, null, null]);
});

test("under FSRS an old card is carried over at its next grade, and the one after goes on from the stored memory", async () => {
  const me = await newUser();
  await setCardSchedule(me, "fsrs");
  const card = await mature(me);
  const returned = await reviewCard(me, card.id, "hard");
  const first = nextMemory(fromSm2(2.2, 30), 30, "hard");
  const stored = await row(card.id);
  assert.deepEqual([stored.stability, stored.difficulty], [first.stability, first.difficulty]);
  assert.equal(stored.intervalDays, Math.round(first.stability));
  assert.equal(stored.repetitions, 5, "the old numbers are kept up");
  assert.deepEqual([returned.dueAt, returned.stability], [stored.dueAt, stored.stability], "what is returned is what is stored");
  await reviewCard(me, card.id, "again");
  const second = nextMemory(first, 0, "again");
  assert.deepEqual([(await row(card.id)).stability, (await row(card.id)).intervalDays], [second.stability, 0]);
});

test("a grade after going back to the classic schedule clears the memory, so a later return starts from where the card really is", async () => {
  const me = await newUser();
  await setCardSchedule(me, "fsrs");
  const card = await mature(me);
  await reviewCard(me, card.id, "good");
  await setCardSchedule(me, "sm2");
  assert.notEqual((await row(card.id)).stability, null, "switching alone writes nothing to a card");
  await reviewCard(me, card.id, "good");
  assert.deepEqual([(await row(card.id)).stability, (await row(card.id)).difficulty], [null, null]);
});

test("another account's card is refused under FSRS too, and nothing is written", async () => {
  const [me, other] = [await newUser(), await newUser()];
  await setCardSchedule(me, "fsrs");
  const theirs = await mature(other);
  await assert.rejects(() => reviewCard(me, theirs.id, "good"), { code: "RESOURCE_NOT_FOUND" });
  assert.deepEqual(await row(theirs.id), theirs);
});

test("a stored choice nobody makes is read as the classic schedule", async () => {
  const me = await newUser();
  await prisma.userProfile.create({ data: { userId: me, cardSchedule: "nonsense" } });
  assert.equal(await getCardSchedule(me), "sm2");
});
