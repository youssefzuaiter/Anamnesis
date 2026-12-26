import { test } from "node:test";
import assert from "node:assert/strict";
import { AppError } from "@/lib/api-response";
import { accountOf, checkToken, sessionFor } from "@/lib/session-check";

const TOKEN = { sub: "user-1", sid: "session-1", name: "A", email: "a@test.local" };
const NO_ANSWER = async () => {
  throw new Error("connect ECONNREFUSED");
};
const session = (): { user: { id?: string; name: string; email: string }; expires: string } => ({ user: { name: "A", email: "a@test.local" }, expires: "2027-01-01T00:00:00.000Z" });

test("a live session keeps its token and an ended one is refused", async () => {
  assert.deepEqual(await checkToken({ ...TOKEN }, async () => true), TOKEN);
  assert.equal(await checkToken({ ...TOKEN }, async () => false), null);
});

test("no answer from the database is neither: the token is kept, marked, and names nobody", async () => {
  const token = await checkToken({ ...TOKEN }, NO_ANSWER);
  assert.deepEqual(token, { ...TOKEN, unchecked: true });
  assert.deepEqual(sessionFor(session(), token!), { expires: session().expires, unchecked: true }, "no id, no name, no session id");
});

test("the mark goes away with the next answer, whichever it is", async () => {
  assert.deepEqual(await checkToken({ ...TOKEN, unchecked: true }, async () => true), TOKEN);
  assert.equal(await checkToken({ ...TOKEN, unchecked: true }, async () => false), null);
});

test("a checked session carries the account and its own id", () => {
  assert.deepEqual(sessionFor(session(), TOKEN), { ...session(), user: { ...session().user, id: "user-1" }, sessionId: "session-1" });
});

test("nobody signed in is null, and an unchecked session is an error rather than nobody", () => {
  assert.equal(accountOf(null), null);
  assert.equal(accountOf(sessionFor(session(), TOKEN)), "user-1");
  assert.throws(() => accountOf(sessionFor(session(), { ...TOKEN, unchecked: true })), (error) => error instanceof AppError && error.code === "INTEGRATION_ERROR");
});
