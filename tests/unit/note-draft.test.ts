/** Unsaved note text kept in the browser (ROADMAP item 77): what is kept, what is offered back and what is thrown away. */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DRAFT_DAYS,
  MAX_TAGS,
  type DraftFields,
  type DraftStorage,
  changedFields,
  clearDrafts,
  countDrafts,
  draftKey,
  fieldsOf,
  fingerprint,
  newestNewDraft,
  parseDraft,
  pruneDrafts,
  readDraft,
  removeDraftsOf,
  sameFields,
  writeDraft,
} from "@/lib/note-draft";

const base: DraftFields = { title: "Photosynthesis", content: "Light reactions.", tags: "bio, exam", isFavorite: false, projectId: null, courseId: null };
const NOTE = "11111111-1111-4111-8111-111111111111";
const NOW = Date.UTC(2026, 11, 23, 20, 0);
const DAY = 86_400_000;

class Memory implements DraftStorage {
  map = new Map<string, string>();
  constructor(private limit = Infinity) {}
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) {
    if (v.length > this.limit) throw new DOMException("full", "QuotaExceededError");
    this.map.set(k, v);
  }
}
const draft = (over: Partial<DraftFields> = {}, at = NOW) => ({ fields: { ...base, ...over }, base: fingerprint(base), at });

test("what the server would store the same way is not a change; anything a person would miss is", () => {
  assert.ok(sameFields(base, { ...base, title: "  Photosynthesis ", tags: "BIO,exam, bio ,", content: "Light reactions." }));
  assert.ok(sameFields({ ...base, content: "a\r\nb" }, { ...base, content: "a\nb" }));
  for (const change of [{ title: "Other" }, { content: "Light reactions. " }, { tags: "bio" }, { isFavorite: true }, { projectId: NOTE }, { courseId: NOTE }]) {
    assert.ok(!sameFields(base, { ...base, ...change }), JSON.stringify(change));
    assert.notEqual(fingerprint(base), fingerprint({ ...base, ...change }));
  }
  assert.equal(fingerprint(base), fingerprint({ ...base, title: "Photosynthesis  " }));
  assert.ok(!sameFields({ ...base, title: "ab", content: "c" }, { ...base, title: "a", content: "bc" }));
});

test("a draft comes back exactly as it was typed", () => {
  const store = new Memory();
  const key = draftKey("me", NOTE);
  assert.equal(writeDraft(store, key, draft({ content: "Line\n\n“quotes” 😀 $x^2$ " })), true);
  assert.deepEqual(readDraft(store, key), draft({ content: "Line\n\n“quotes” 😀 $x^2$ " }));
});

test("a browser that refuses to store says so, and the older copy is still there", () => {
  const store = new Memory(1000);
  const key = draftKey("me", NOTE);
  assert.equal(writeDraft(store, key, draft()), true);
  assert.equal(writeDraft(store, key, draft({ content: "x".repeat(2000) })), false);
  assert.equal(readDraft(store, key)?.fields.content, base.content);
});

test("anything that is not a draft of ours reads as none", () => {
  const good = JSON.stringify({ v: 1, ...draft() });
  assert.ok(parseDraft(good));
  for (const raw of [null, "", "{", "null", "[]", "1", JSON.stringify({ ...JSON.parse(good), v: 2 }), JSON.stringify({ ...JSON.parse(good), at: "now" }), JSON.stringify({ ...JSON.parse(good), base: 4 }), JSON.stringify({ v: 1, at: NOW, base: "x", fields: null })])
    assert.equal(parseDraft(raw), null, String(raw));
  for (const field of Object.keys(base)) {
    const broken = JSON.parse(good);
    broken.fields[field] = { toString: "no" };
    assert.equal(parseDraft(JSON.stringify(broken)), null, field);
  }
});

test("the newest unfinished new note is offered: only this account's, never a saved note's draft or the one on screen", () => {
  const store = new Memory();
  writeDraft(store, draftKey("me", "new-a"), draft({ title: "Older" }, NOW - 5000));
  writeDraft(store, draftKey("me", "new-b"), draft({ title: "Newest" }, NOW));
  writeDraft(store, draftKey("me", NOTE), draft({ title: "A saved note" }, NOW + 1));
  writeDraft(store, draftKey("someone", "new-c"), draft({ title: "Not mine" }, NOW + 2));
  store.setItem(draftKey("me", "new-d"), "garbage");
  assert.deepEqual([newestNewDraft(store, "me", null)?.place, newestNewDraft(store, "me", null)?.draft.fields.title], ["new-b", "Newest"]);
  assert.equal(newestNewDraft(store, "me", "new-b")?.place, "new-a");
  assert.equal(newestNewDraft(store, "nobody", null), null);
});

test("old and unreadable drafts are cleared; recent ones and other keys are not", () => {
  const store = new Memory();
  store.setItem("anamnesis-theme", "dark");
  writeDraft(store, draftKey("me", "new-old"), draft({}, NOW - (DRAFT_DAYS + 1) * DAY));
  writeDraft(store, draftKey("me", "new-kept"), draft({}, NOW - (DRAFT_DAYS - 1) * DAY));
  store.setItem(draftKey("me", "new-bad"), "{");
  pruneDrafts(store, NOW);
  assert.deepEqual([...store.map.keys()], ["anamnesis-theme", draftKey("me", "new-kept")]);
});

test("locking or deleting a note removes its draft whoever wrote it; signing out removes every draft and nothing else", () => {
  const store = new Memory();
  store.setItem("anamnesis-theme", "dark");
  for (const [who, place] of [["me", NOTE], ["you", NOTE], ["me", "new-a"], ["me", `x${NOTE}`]]) writeDraft(store, draftKey(who, place), draft());
  assert.equal(countDrafts(store), 4);
  removeDraftsOf(store, NOTE);
  assert.deepEqual([...store.map.keys()], ["anamnesis-theme", draftKey("me", "new-a"), draftKey("me", `x${NOTE}`)]);
  clearDrafts(store);
  assert.deepEqual([...store.map.keys()], ["anamnesis-theme"]);
});

test("two versions of a note name what differs, in the order the form shows it", () => {
  assert.deepEqual(changedFields(base, { ...base, title: " Photosynthesis", tags: "BIO, exam" }), []);
  assert.deepEqual(changedFields(base, { ...base, content: "x", isFavorite: true }), ["text", "favorite"]);
  assert.deepEqual(changedFields(base, { title: "x", content: "x", tags: "", isFavorite: true, projectId: NOTE, courseId: NOTE }), ["title", "text", "tags", "favorite", "project", "course"]);
});

test("tags past the number a note may have are not a change, because the server drops them", () => {
  const tags = Array.from({ length: MAX_TAGS }, (_, i) => `t${i}`).join(", ");
  assert.ok(sameFields({ ...base, tags }, { ...base, tags: `${tags}, extra` }));
  assert.equal(fingerprint({ ...base, tags }), fingerprint({ ...base, tags: `${tags}, extra` }));
});

test("a stored note reads as the form's fields", () => {
  const note = { title: "T", content: "a\r\nb", tags: ["one", "two"], isFavorite: true, projectId: NOTE, courseId: null };
  assert.equal(fingerprint(fieldsOf(note)), fingerprint({ title: "T", content: "a\nb", tags: "one,two", isFavorite: true, projectId: NOTE, courseId: null }));
});
