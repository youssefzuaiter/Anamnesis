import test from "node:test";
import assert from "node:assert/strict";
import { namesTheAccount } from "../e2e/feed-identity";

const EMAIL = "e2e-1797935730395@test.local";

test("a random id that happens to contain e2e- is not the account's address", () => {
  assert.equal(namesTheAccount("UID:task-b8b8a8cc-fe2e-496e-a9df-c584ed0e7bf2@anamnesis", EMAIL), false);
});

test("the address, its first half alone, and the person's name are each found", () => {
  assert.equal(namesTheAccount(`ORGANIZER:mailto:${EMAIL}`, EMAIL), true);
  assert.equal(namesTheAccount("X-OWNER:e2e-1797935730395", EMAIL), true);
  assert.equal(namesTheAccount("X-WR-CALNAME:E2E Runner's calendar", EMAIL), true);
});
