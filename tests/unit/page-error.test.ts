import { test } from "node:test";
import assert from "node:assert/strict";
import { errorReference, isOutdatedPage, wayOut } from "@/lib/page-error";

const named = (name: string, message = "") => Object.assign(new Error(message), { name });

test("a page left open across an update is told apart from a fault", () => {
  assert.equal(isOutdatedPage(named("ChunkLoadError")), true);
  assert.equal(isOutdatedPage(new Error("Failed to load chunk /_next/static/chunks/a.js from module 12")), true);
  assert.equal(isOutdatedPage(new Error("Loading chunk 12 failed.")), true);
  assert.equal(isOutdatedPage(new Error('Server Action "4f2a" was not found on the server.')), true);
  for (const other of [new Error("Loading failed"), new TypeError("x is undefined"), "ChunkLoadError", null, undefined, {}]) {
    assert.equal(isOutdatedPage(other), false, String(other));
  }
});

test("only the framework's own reference is shown, never a message", () => {
  assert.equal(errorReference(Object.assign(new Error("secret"), { digest: "2338147191" })), "2338147191");
  assert.equal(errorReference(Object.assign(new Error("x"), { digest: "2338147191@E394" })), "2338147191@E394");
  for (const other of [new Error("secret"), { digest: 5 }, { digest: "" }, { digest: "a b <i>" }, { digest: "9".repeat(80) }, null, "text"]) {
    assert.equal(errorReference(other), null);
  }
});

test("the way out is the list of the page that failed, or Today when that list is what failed", () => {
  assert.deepEqual(wayOut("/notes/abc"), { href: "/notes", label: "Notes" });
  assert.deepEqual(wayOut("/notes"), { href: "/", label: "Today" });
  assert.deepEqual(wayOut("/notes/"), { href: "/", label: "Today" });
  assert.deepEqual(wayOut("/audit"), { href: "/", label: "Today" });
  assert.equal(wayOut("/"), null);
});
