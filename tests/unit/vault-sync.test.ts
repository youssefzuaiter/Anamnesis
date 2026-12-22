import { test } from "node:test";
import assert from "node:assert/strict";
import { decideLinked, newFilePath, readSyncFile, relPathProblem, stateOf, syncFileText, type Fields } from "@/lib/vault-sync";

const f = (over: Partial<Fields> = {}): Fields => ({ title: "Backprop", content: "chain rule", tags: ["ml"], favorite: false, ...over });

test("the state is the same for the same fields and changes with each field", () => {
  assert.equal(stateOf(f()), stateOf(f()));
  for (const change of [{ title: "Other" }, { content: "x" }, { tags: ["ml", "x"] }, { favorite: true }]) assert.notEqual(stateOf(f(change)), stateOf(f()), JSON.stringify(change));
  assert.equal(stateOf(f({ content: "a\r\nb" })), stateOf(f({ content: "a\nb" })), "line breaks alone are not a change");
  assert.equal(stateOf(f({ title: "e\u0301" })), stateOf(f({ title: "\u00e9" })), "a title is compared as NFC");
});

test("a note written as a file reads back to the same state, in either direction", () => {
  const fields = f({ title: 'Say "hi": a/b', content: "---\nnot front matter\n---\n\ntext\n", tags: ["a b", "ç"], favorite: true });
  const read = readSyncFile("Say hi.md", syncFileText(fields), { tags: [], favorite: false });
  assert.ok("fields" in read);
  if (!("fields" in read)) return;
  assert.equal(stateOf(read.fields), stateOf(fields));
  assert.equal(read.ours, true);
  assert.equal(read.extras, false);
});

test("another tool's note is titled by its file name; tags it does not state stay as the app has them", () => {
  const read = readSyncFile("Notes/Plan.md", "# Plan\n\nbody", { tags: ["kept"], favorite: true });
  assert.ok("fields" in read);
  if (!("fields" in read)) return;
  assert.deepEqual([read.fields.title, read.fields.content, read.fields.tags, read.fields.favorite, read.ours, read.extras], ["Plan", "# Plan\n\nbody", ["kept"], true, false, false]);
  const tagged = readSyncFile("Plan.md", "---\ntags: [exam, '#ml']\n---\nbody", { tags: ["kept"], favorite: false });
  assert.ok("fields" in tagged);
  if ("fields" in tagged) assert.deepEqual(tagged.fields.tags, ["exam", "ml"]);
});

test("properties this app cannot hold make the file extras, so the app never rewrites it", () => {
  for (const raw of ["---\nstatus: draft\n---\nbody", "---\nanamnesis: 1\ntitle: \"A\"\ncourse: \"CMP2003\"\n---\nbody"]) {
    const read = readSyncFile("A.md", raw, { tags: [], favorite: false });
    assert.ok("fields" in read);
    if ("fields" in read) assert.equal(read.extras, true, raw);
  }
});

test("a file that cannot be a note is skipped with a reason, never thrown", () => {
  assert.ok("skip" in readSyncFile(".md", "x", { tags: [], favorite: false }));
  assert.ok("skip" in readSyncFile("A.md", "a\u0000b", { tags: [], favorite: false }));
  assert.ok("skip" in readSyncFile("A.md", "x".repeat(600_000), { tags: [], favorite: false }));
});

const base = { link: { state: "s0" }, note: { state: "s0", trashed: false, locked: false }, file: { state: "s0", extras: false } };
test("the three-way decision: nothing, pull, push, conflict, and the safe refusals", () => {
  assert.equal(decideLinked(base), "none");
  assert.equal(decideLinked({ ...base, file: { state: "s1", extras: false } }), "pull");
  assert.equal(decideLinked({ ...base, file: { state: "s1", extras: true } }), "pull", "extras never stop a pull");
  assert.equal(decideLinked({ ...base, note: { ...base.note, state: "s2" } }), "push");
  assert.equal(decideLinked({ ...base, note: { ...base.note, state: "s2" }, file: { state: "s0", extras: true } }), "blocked");
  assert.equal(decideLinked({ ...base, note: { ...base.note, state: "s2" }, file: { state: "s1", extras: false } }), "conflict");
  assert.equal(decideLinked({ ...base, note: { ...base.note, state: "s2" }, file: { state: "s2", extras: false } }), "adopt-state", "both changed to the same thing");
  assert.equal(decideLinked({ ...base, file: null }), "restore-file");
  assert.equal(decideLinked({ ...base, note: { ...base.note, trashed: true }, file: { state: "s1", extras: false } }), "skip-trashed");
  assert.equal(decideLinked({ ...base, note: { ...base.note, locked: true }, file: { state: "s1", extras: false } }), "skip-locked");
  assert.equal(decideLinked({ ...base, note: { ...base.note, locked: true }, file: null }), "skip-locked");
});

test("a path inside the folder is a plain relative .md path, and nothing else", () => {
  for (const ok of ["A.md", "Courses/ML/Notes.md", "ü ş/İ.MD", "a b/c.md"]) assert.equal(relPathProblem(ok), null, ok);
  for (const bad of ["", "/abs.md", "../x.md", "a/../x.md", "a//b.md", "a/./b.md", ".hidden.md", ".obsidian/x.md", "a/.trash/x.md", "C:/x.md", "a\\b.md", "a\u0000b.md", "a.txt", "a/", "x".repeat(300) + ".md", ("a/".repeat(10)) + "b.md"]) {
    assert.notEqual(relPathProblem(bad), null, JSON.stringify(bad));
  }
});

test("a new file is named by the title, never over a name that is taken, case-insensitively", () => {
  const taken = new Set<string>();
  assert.equal(newFilePath("Backprop", taken), "Backprop.md");
  assert.equal(newFilePath("backprop", taken), "backprop (2).md");
  assert.equal(newFilePath("BACKPROP", taken), "BACKPROP (3).md");
  assert.equal(newFilePath('a/b: c?', taken), "a-b- c-.md");
  const longer = newFilePath("ş".repeat(300), taken);
  assert.ok(Buffer.byteLength(longer) <= 200 && longer.endsWith(".md"));
  assert.equal(relPathProblem(longer), null);
  assert.equal(newFilePath("", taken), "Untitled.md");
});
