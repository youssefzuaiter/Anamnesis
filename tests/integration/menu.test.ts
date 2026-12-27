/** The simpler menu (ROADMAP item 84) against a real Postgres: whose choice is stored, and which pages count as empty. */
import "dotenv/config";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { emptyPages, getHiddenPages, setHiddenPages } from "@/repositories/menu-repository";

const made: string[] = [];
const newUser = async () => {
  const user = await prisma.user.create({ data: { email: `menu-${randomUUID()}@test.local`, passwordHash: "x" } });
  made.push(user.id);
  return user.id;
};
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: made } } });
  await prisma.$disconnect();
});

test("an account that never chose hides nothing, and reading makes no profile", async () => {
  const me = await newUser();
  assert.deepEqual(await getHiddenPages(me), []);
  assert.equal(await prisma.userProfile.count({ where: { userId: me } }), 0);
});

test("the choice is the account's own, and leaves the rest of the profile alone", async () => {
  const [me, other] = [await newUser(), await newUser()];
  await prisma.userProfile.create({ data: { userId: me, university: "Mine", areas: "both" } });
  await setHiddenPages(me, ["/goals", "/canvas"]);
  assert.deepEqual(await getHiddenPages(me), ["/canvas", "/goals"]);
  assert.deepEqual(await getHiddenPages(other), []);
  const profile = await prisma.userProfile.findUniqueOrThrow({ where: { userId: me } });
  assert.deepEqual([profile.university, profile.areas], ["Mine", "both"]);
  await setHiddenPages(me, []);
  assert.deepEqual(await getHiddenPages(me), []);
});

test("two first choices at once on an account with no profile both succeed", async () => {
  const me = await newUser();
  await Promise.all([setHiddenPages(me, ["/goals"]), setHiddenPages(me, ["/goals"]), setHiddenPages(me, ["/goals"])]);
  assert.deepEqual(await getHiddenPages(me), ["/goals"]);
});

test("a stored page this release does not know is ignored", async () => {
  const me = await newUser();
  await prisma.userProfile.create({ data: { userId: me, hiddenPages: ["/gone", "/goals", "/settings"] } });
  assert.deepEqual(await getHiddenPages(me), ["/goals"]);
});

test("a page is empty until the account itself has something live in it", async () => {
  const [me, other] = [await newUser(), await newUser()];
  const every = ["/collections", "/canvas", "/projects", "/goals", "/courses", "/cards", "/references"];
  const fill = async (userId: string) => {
    await prisma.collection.create({ data: { userId, name: "C", view: "table" } });
    await prisma.canvas.create({ data: { userId, name: "B" } });
    await prisma.project.create({ data: { userId, title: "P", category: "Work" } });
    await prisma.goal.create({ data: { userId, title: "G", category: "Work" } });
    await prisma.course.create({ data: { userId, code: "X1", title: "X", term: "Fall 2026" } });
    await prisma.flashcard.create({ data: { userId, question: "Q", answer: "A" } });
    await prisma.reference.create({ data: { userId, key: "k", type: "book", title: "R" } });
  };
  await fill(other);
  assert.deepEqual(await emptyPages(me), every);
  assert.deepEqual(await emptyPages(other), []);

  await fill(me);
  const deletedAt = new Date();
  await prisma.project.updateMany({ where: { userId: me }, data: { deletedAt } });
  await prisma.goal.updateMany({ where: { userId: me }, data: { deletedAt } });
  await prisma.course.updateMany({ where: { userId: me }, data: { deletedAt } });
  const note = await prisma.note.create({ data: { userId: me, title: "Trashed", content: "", deletedAt } });
  await prisma.flashcard.updateMany({ where: { userId: me }, data: { noteId: note.id } });
  assert.deepEqual(await emptyPages(me), ["/projects", "/goals", "/courses", "/cards"], "the trash does not count");
});
