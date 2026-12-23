import { test } from "node:test";
import assert from "node:assert/strict";
import { TRASH_KINDS } from "@/lib/domain";
import { hasTrash, sectionFor } from "@/lib/missing-page";

test("a missing page leads back to the list it belongs to", () => {
  assert.deepEqual(sectionFor("/notes/abc"), { href: "/notes", label: "Notes" });
  assert.deepEqual(sectionFor("/collections/abc/edit"), { href: "/collections", label: "Collections" });
  assert.deepEqual(sectionFor("/tasks/abc/"), { href: "/tasks", label: "Tasks" });
});

test("an address in no section has no list to go back to", () => {
  for (const path of ["/", "/nowhere", "/notesabc", "/Notes/x", "//evil.example/notes", ""]) assert.equal(sectionFor(path), null, path);
});

test("the trash is offered for exactly the kinds that go there", () => {
  const offered = ["/notes", "/tasks", "/projects", "/goals", "/calendar", "/canvas", "/collections", "/courses", "/references", "/"].filter(hasTrash);
  assert.deepEqual(offered, TRASH_KINDS.map((kind) => `/${kind}s`));
});
