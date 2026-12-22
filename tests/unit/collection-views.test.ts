import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_EXTRA_VIEWS, boardSummary, cardProperties, checkView, collectionHref, conditionText, effectiveSpec, moveRow, readStoredViews, readWithout, sortRows, statusCounts } from "@/lib/collection-views";
import type { CollectionSpec } from "@/lib/collection";
import type { PropertyDefinitionLike } from "@/lib/note-properties";

const defs: PropertyDefinitionLike[] = [
  { name: "Status", type: "select", options: ["Backlog", "Reading", "Done"] },
  { name: "Due", type: "date", options: [] },
  { name: "Rating", type: "number", options: [] },
];
const spec: CollectionSpec = { name: "Reading list", view: "board", tag: "paper", conditions: [], groupBy: "Status", dateBy: null, columns: [] };
const stored = { id: "v1", name: "By date", view: "week", groupBy: null, dateBy: "Due", columns: [] };

test("a view is checked like a collection: strict keys, a real kind, and the property that kind needs", () => {
  const good = checkView({ name: " By  date ", view: "week", groupBy: null, dateBy: "due", columns: [] }, defs);
  assert.deepEqual(good, { ok: true, value: { name: "By date", view: "week", groupBy: null, dateBy: "Due", columns: [] } });
  const table = checkView({ name: "T", view: "table", groupBy: null, dateBy: null, columns: ["Status", "Rating"] }, defs);
  assert.equal(table.ok && table.value.columns.join(), "Status,Rating");
  const bad: unknown[] = [
    null, [], "x",
    { name: "", view: "table", groupBy: null, dateBy: null, columns: [] },
    { name: "x".repeat(61), view: "table", groupBy: null, dateBy: null, columns: [] },
    { name: "B", view: "board", groupBy: "Rating", dateBy: null, columns: [] },
    { name: "B", view: "board", groupBy: null, dateBy: null, columns: [] },
    { name: "W", view: "week", groupBy: null, dateBy: "Status", columns: [] },
    { name: "T", view: "gallery", groupBy: null, dateBy: null, columns: [] },
    { name: "T", view: "table", groupBy: null, dateBy: null, columns: ["Nope"] },
    { name: "T", view: "table", groupBy: null, dateBy: null, columns: [], userId: "someone" },
    { name: "T", view: "table", groupBy: null, dateBy: null, columns: [], id: "mine" },
    { name: "T", view: "table", groupBy: null, dateBy: null, columns: [], conditions: [] },
  ];
  for (const raw of bad) assert.equal(checkView(raw, defs).ok, false, JSON.stringify(raw)?.slice(0, 80));
});

test("stored views are read leniently and never throw", () => {
  assert.deepEqual(readStoredViews([stored]), [stored]);
  for (const junk of [null, undefined, "x", 3, {}]) assert.deepEqual(readStoredViews(junk), []);
  assert.deepEqual(readStoredViews([null, 1, { id: 2, name: "a" }, { id: "x" }, stored, { ...stored, view: "gallery" }]).map((v) => [v.id, v.view]), [["v1", "week"]]);
  assert.equal(readStoredViews([stored, stored]).length, 1, "one id once");
  assert.equal(readStoredViews(Array.from({ length: 40 }, (_, i) => ({ ...stored, id: `v${i}` }))).length, MAX_EXTRA_VIEWS);
});

test("the chosen view replaces how it is shown and never the filter; an unknown one is the first view", () => {
  const filtered: CollectionSpec = { ...spec, conditions: [{ property: "Rating", op: "gt", value: 3 }] };
  const week = effectiveSpec(filtered, readStoredViews([stored]), "v1");
  assert.equal(week.active, "v1");
  assert.deepEqual([week.spec.view, week.spec.dateBy, week.spec.groupBy], ["week", "Due", null]);
  assert.deepEqual([week.spec.tag, week.spec.conditions, week.spec.name], [filtered.tag, filtered.conditions, "Reading list"]);
  for (const id of [undefined, null, "gone", ["v1"], "__proto__"]) {
    const first = effectiveSpec(filtered, readStoredViews([stored]), id);
    assert.equal(first.active, null);
    assert.deepEqual(first.spec, filtered);
  }
});

test("the summary counts notes per option in order, then those with none, and only when there are some", () => {
  const rows = [{ properties: { Status: "Done" } }, { properties: { Status: "done" } }, { properties: { Status: "Backlog" } }, { properties: null }];
  assert.deepEqual(statusCounts(rows, defs[0]), [
    { name: "Backlog", count: 1 },
    { name: "Reading", count: 0 },
    { name: "Done", count: 2 },
    { name: "No value", count: 1 },
  ]);
  assert.deepEqual(statusCounts(rows.slice(0, 3), defs[0]).map((s) => s.name), ["Backlog", "Reading", "Done"]);
});

test("a card shows the chosen properties, or its first two that have a value, never the one it is grouped by", () => {
  const note = { properties: { Status: "Reading", Due: "2026-12-20", Rating: 4, Mood: "Good" } };
  const all: PropertyDefinitionLike[] = [...defs, { name: "Mood", type: "select", options: ["Good"] }];
  assert.deepEqual(cardProperties(note, spec, all).map((p) => p.def.name), ["Due", "Rating"]);
  assert.deepEqual(cardProperties(note, { ...spec, columns: ["Mood", "Status"] }, all).map((p) => [p.def.name, p.value]), [["Mood", "Good"]]);
  assert.deepEqual(cardProperties({ properties: null }, { ...spec, columns: ["Mood"] }, all), []);
});

test("the last option is the finish: progress counts it, and a finished note is never overdue", () => {
  const rows = [
    { properties: { Status: "Done", Due: "2026-01-01" } },
    { properties: { Status: "Reading", Due: "2026-01-01" } },
    { properties: { Status: "Reading", Due: "2026-12-22" } },
    { properties: { Due: "2026-12-21" } },
  ];
  assert.deepEqual(boardSummary(rows, spec, defs, "2026-12-22"), { finish: "Done", finished: 1, total: 4, overdue: 2 });
  assert.equal(boardSummary(rows, { ...spec, columns: ["Rating"] }, defs, "2026-12-22")?.overdue, 0, "only dates the cards show");
  assert.equal(boardSummary(rows, { ...spec, groupBy: "Gone" }, defs, "2026-12-22"), null);
});

test("sorting: newest edit as given, title, or a date or number with empty ones last; anything else is as given", () => {
  const rows = [
    { title: "b", properties: { Rating: 2 } },
    { title: "C", properties: {} },
    { title: "a", properties: { Rating: 10, Due: "2026-01-01" } },
  ];
  const by = (sort: unknown) => sortRows(rows, sort, defs).map((r) => r.title).join("");
  assert.deepEqual([by(undefined), by("title"), by("p:Rating"), by("p:Due")], ["bCa", "abC", "baC", "abC"]);
  for (const bad of ["p:Status", "p:Nope", "x", ["title"]]) assert.equal(by(bad), "bCa");
  assert.equal(rows[0].title, "b", "the list given is not changed");
});

test("the address keeps what is set, drops what is not, and round-trips odd names", () => {
  assert.equal(collectionHref("c1", {}), "/collections/c1");
  const href = collectionHref("c1", { view: "v1", group: "A & B", sort: "title", q: "x=1", without: [2, 0] });
  const q = new URL(href, "http://x").searchParams;
  assert.deepEqual([q.get("view"), q.get("group"), q.get("sort"), q.get("q"), q.get("without")], ["v1", "A & B", "title", "x=1", "0,2"]);
  assert.deepEqual(readWithout("0,2"), [0, 2]);
  for (const bad of [undefined, "", "a", "-1", "1.5", ["1"], "9999", "7"]) assert.deepEqual(readWithout(bad), []);
});

test("a condition reads as plain words", () => {
  assert.equal(conditionText({ property: "Rating", op: "gt", value: 3 }), "Rating is greater than 3");
  assert.equal(conditionText({ property: "Status", op: "not_set", value: null }), "Status is empty");
  assert.equal(conditionText({ property: "Read", op: "is", value: true }), "Read is checked");
  assert.equal(conditionText({ property: "Read", op: "is", value: false }), "Read is not checked");
});

test("moving a card changes that note's one property and nothing else", () => {
  const rows = [{ id: "1", properties: { Status: "Done", Rating: 1 } }, { id: "2", properties: null }];
  assert.deepEqual(moveRow(rows, "1", "Status", "Reading")[0].properties, { Status: "Reading", Rating: 1 });
  assert.deepEqual(moveRow(rows, "1", "Status", null)[0].properties, { Rating: 1 });
  assert.deepEqual(moveRow(rows, "2", "Status", "Done")[1].properties, { Status: "Done" });
  assert.deepEqual(rows[0].properties, { Status: "Done", Rating: 1 });
});
