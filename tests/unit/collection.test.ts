import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkSpec,
  matches,
  missingProperties,
  groupBoard,
  weekDays,
  weekStartOf,
  shiftWeek,
  groupWeek,
  readStoredSpec,
  MAX_CONDITIONS,
  MAX_COLLECTIONS,
  type CollectionSpec,
} from "@/lib/collection";
import type { PropertyDefinitionLike } from "@/lib/note-properties";

const defs: PropertyDefinitionLike[] = [
  { name: "Status", type: "select", options: ["To read", "Reading", "Done"] },
  { name: "Rating", type: "number", options: [] },
  { name: "Due", type: "date", options: [] },
  { name: "Reviewed", type: "checkbox", options: [] },
  { name: "Source", type: "link", options: [] },
  { name: "Summary", type: "text", options: [] },
];
const base = { name: "Papers", view: "table", tag: null, conditions: [], groupBy: null, dateBy: null, columns: [] };
const ok = (raw: unknown) => {
  const r = checkSpec(raw, defs);
  assert.ok(r.ok, JSON.stringify(r));
  return r.ok ? r.spec : (null as never);
};
const bad = (raw: unknown) => assert.equal(checkSpec(raw, defs).ok, false, JSON.stringify(raw));

test("a collection has a name of 1 to 60 characters and a known view", () => {
  assert.equal(ok({ ...base, name: "  Reading   list " }).name, "Reading list");
  for (const name of ["", "   ", "x".repeat(61), "a\nb", 5, null]) bad({ ...base, name });
  for (const view of ["gallery", "", null, 5]) bad({ ...base, view });
  bad("Papers");
  bad(null);
  bad({ ...base, extra: 1 });
});

test("a tag is trimmed, loses a leading #, and is at most 50 characters", () => {
  assert.equal(ok({ ...base, tag: " #paper " }).tag, "paper");
  assert.equal(ok({ ...base, tag: "" }).tag, null);
  bad({ ...base, tag: "x".repeat(51) });
  bad({ ...base, tag: 5 });
});

test("a board needs a select to group by and a week needs a date; other views ignore both", () => {
  assert.equal(ok({ ...base, view: "board", groupBy: "Status" }).groupBy, "Status");
  bad({ ...base, view: "board" });
  bad({ ...base, view: "board", groupBy: "Rating" });
  bad({ ...base, view: "board", groupBy: "Nope" });
  assert.equal(ok({ ...base, view: "week", dateBy: "Due" }).dateBy, "Due");
  bad({ ...base, view: "week" });
  bad({ ...base, view: "week", dateBy: "Status" });
  const table = ok({ ...base, view: "table", groupBy: "Status", dateBy: "Due" });
  assert.deepEqual([table.groupBy, table.dateBy], [null, null]);
});

test("table columns are existing properties, distinct, at most 4", () => {
  assert.deepEqual(ok({ ...base, columns: ["Status", "rating", "Status"] }).columns, ["Status", "Rating"]);
  bad({ ...base, columns: ["Nope"] });
  bad({ ...base, columns: ["Status", "Rating", "Due", "Reviewed", "Source"] });
  bad({ ...base, columns: "Status" });
});

test("a condition names an existing property, an operator that type allows, and a value that fits", () => {
  const spec = ok({
    ...base,
    conditions: [
      { property: "Status", op: "is_not", value: "done" },
      { property: "Rating", op: "gt", value: "3" },
      { property: "Due", op: "before", value: "2026-12-31" },
      { property: "Reviewed", op: "is", value: false },
      { property: "Summary", op: "contains", value: " attention " },
    ],
  });
  assert.equal(ok({ ...base, conditions: [{ property: "Source", op: "not_set", value: null }] }).conditions[0].op, "not_set");
  assert.deepEqual(spec.conditions.map((c) => [c.property, c.op, c.value]), [
    ["Status", "is_not", "Done"],
    ["Rating", "gt", 3],
    ["Due", "before", "2026-12-31"],
    ["Reviewed", "is", false],
    ["Summary", "contains", "attention"],
  ]);
  const cases: unknown[] = [
    { property: "Nope", op: "is", value: "x" },
    { property: "Status", op: "gt", value: "Done" },
    { property: "Status", op: "is", value: "Abandoned" },
    { property: "Rating", op: "gt", value: "high" },
    { property: "Due", op: "before", value: "2026-02-30" },
    { property: "Reviewed", op: "set", value: null },
    { property: "Reviewed", op: "is", value: "yes" },
    { property: "Summary", op: "contains", value: "" },
    { property: "Summary", op: "contains", value: "x".repeat(101) },
    { property: "Status", op: "set", value: "Done" },
    { property: "Status", op: "is", value: "Done", extra: 1 },
    { property: "__proto__", op: "is", value: "x" },
    "Status",
    null,
  ];
  for (const c of cases) bad({ ...base, conditions: [c] });
  bad({ ...base, conditions: Array.from({ length: MAX_CONDITIONS + 1 }, () => ({ property: "Status", op: "set", value: null })) });
  assert.equal(ok({ ...base, conditions: Array.from({ length: MAX_CONDITIONS }, () => ({ property: "Status", op: "set", value: null })) }).conditions.length, MAX_CONDITIONS);
});

test("the caps are 5 conditions and 30 collections", () => {
  assert.deepEqual([MAX_CONDITIONS, MAX_COLLECTIONS], [5, 30]);
});

const spec = (over: Partial<CollectionSpec>): CollectionSpec => ({ name: "C", view: "table", tag: null, conditions: [], groupBy: null, dateBy: null, columns: [], ...over });
const note = (tags: string[], properties: Record<string, unknown> | null) => ({ id: "n", title: "T", tags, properties });

test("a note matches when it has the tag and satisfies every condition", () => {
  const n = note(["paper", "ml"], { Status: "Reading", Rating: 4, Due: "2026-12-24", Reviewed: true, Summary: "Attention is all you need" });
  assert.ok(matches(n, spec({ tag: "paper" }), defs));
  assert.ok(!matches(n, spec({ tag: "other" }), defs));
  assert.ok(matches(n, spec({ conditions: [{ property: "Status", op: "is", value: "Reading" }, { property: "Rating", op: "gt", value: 3 }] }), defs));
  assert.ok(!matches(n, spec({ conditions: [{ property: "Status", op: "is", value: "Reading" }, { property: "Rating", op: "lt", value: 3 }] }), defs));
  assert.ok(matches(n, spec({ conditions: [{ property: "Summary", op: "contains", value: "ATTENTION" }] }), defs));
  assert.ok(matches(n, spec({ conditions: [{ property: "Due", op: "after", value: "2026-12-01" }, { property: "Due", op: "before", value: "2026-12-25" }, { property: "Due", op: "is", value: "2026-12-24" }] }), defs));
  assert.ok(matches(n, spec({ conditions: [{ property: "Reviewed", op: "is", value: true }] }), defs));
  assert.ok(matches(note([], null), spec({}), defs), "no tag and no condition matches every note");
});

test("an empty property: is_not and not_set match it; is, gt, lt, before, after and set do not; an unchecked box is false", () => {
  const n = note([], {});
  const c = (property: string, op: never, value: unknown = null) => matches(n, spec({ conditions: [{ property, op, value } as never] }), defs);
  assert.ok(c("Status", "is_not" as never, "Done"));
  assert.ok(c("Status", "not_set" as never));
  assert.ok(!c("Status", "is" as never, "Done"));
  assert.ok(!c("Status", "set" as never));
  assert.ok(!c("Rating", "gt" as never, 0));
  assert.ok(!c("Rating", "lt" as never, 5));
  assert.ok(!c("Due", "before" as never, "2030-01-01"));
  assert.ok(!c("Due", "after" as never, "2000-01-01"));
  assert.ok(c("Reviewed", "is" as never, false));
  assert.ok(!c("Reviewed", "is" as never, true));
});

test("a value that no longer fits its definition counts as not set", () => {
  const n = note([], { Status: "Abandoned", Rating: "high" });
  assert.ok(matches(n, spec({ conditions: [{ property: "Status", op: "not_set", value: null }, { property: "Rating", op: "not_set", value: null }] }), defs));
});

test("a condition on a property that was removed matches nothing, and is reported", () => {
  const s = spec({ conditions: [{ property: "Gone", op: "set", value: null }, { property: "Status", op: "set", value: null }], view: "board", groupBy: "Also gone" });
  assert.ok(!matches(note([], { Status: "Done" }), s, defs));
  assert.deepEqual(missingProperties(s, defs), ["Gone", "Also gone"]);
  assert.deepEqual(missingProperties(spec({}), defs), []);
});

test("a board has one column per option in order, then 'No value', and a value matches its option ignoring case", () => {
  const status = defs[0];
  const rows = [
    { id: "a", properties: { Status: "Done" } },
    { id: "b", properties: { Status: "to read" } },
    { id: "c", properties: {} },
    { id: "d", properties: { Status: "Abandoned" } },
    { id: "e", properties: null },
  ];
  const cols = groupBoard(rows, status);
  assert.deepEqual(cols.map((c) => [c.name, c.rows.map((r) => r.id)]), [
    ["To read", ["b"]],
    ["Reading", []],
    ["Done", ["a"]],
    ["No value", ["c", "d", "e"]],
  ]);
});

test("a board shows 'No value' only when some note has no value", () => {
  const status = defs[0];
  const cols = groupBoard([{ id: "a", properties: { Status: "Done" } }], status);
  assert.deepEqual(cols.map((c) => c.name), ["To read", "Reading", "Done"]);
  assert.deepEqual(groupBoard([], status).map((c) => c.name), ["To read", "Reading", "Done"]);
});

test("weeks start on Monday, shift by whole weeks across year ends and a leap day, and have seven days", () => {
  assert.equal(weekStartOf("2026-12-22"), "2026-12-21");
  assert.equal(weekStartOf("2026-12-21"), "2026-12-21");
  assert.equal(weekStartOf("2026-12-27"), "2026-12-21");
  assert.equal(weekStartOf("2027-01-03"), "2026-12-28");
  assert.equal(weekStartOf("2028-03-01"), "2028-02-28");
  assert.equal(shiftWeek("2026-12-28", 1), "2027-01-04");
  assert.equal(shiftWeek("2028-02-28", -1), "2028-02-21");
  assert.equal(shiftWeek("2028-02-21", 1), "2028-02-28");
  assert.deepEqual(weekDays("2028-02-28").map((d) => d.date), ["2028-02-28", "2028-02-29", "2028-03-01", "2028-03-02", "2028-03-03", "2028-03-04", "2028-03-05"]);
  assert.equal(weekDays("2026-12-21")[0].label, "Mon 21");
  assert.equal(weekStartOf("nonsense"), null);
  assert.equal(weekStartOf("2026-02-30"), null);
  assert.equal(shiftWeek("nonsense", 1), null);
});

test("the week view puts each dated note on its day, and counts the undated and the other weeks apart", () => {
  const date = defs[2];
  const rows = [
    { id: "a", properties: { Due: "2026-12-21" } },
    { id: "b", properties: { Due: "2026-12-27" } },
    { id: "c", properties: { Due: "2026-12-28" } },
    { id: "d", properties: {} },
    { id: "e", properties: { Due: "2026-12-21" } },
  ];
  const w = groupWeek(rows, date, "2026-12-21");
  assert.deepEqual(w.days.map((d) => d.rows.map((r) => r.id)), [["a", "e"], [], [], [], [], [], ["b"]]);
  assert.deepEqual(w.undated.map((r) => r.id), ["d"]);
  assert.equal(w.elsewhere, 1);
});

test("a stored collection is read leniently: bad conditions are dropped, a bad view falls back to table, nothing throws", () => {
  const row = {
    name: "Papers",
    view: "board",
    tag: "paper",
    conditions: [
      { property: "Status", op: "is", value: "Done" },
      { property: 5, op: "is", value: "x" },
      { property: "Status", op: "nonsense", value: "x" },
      null,
      "text",
      { property: "Status", op: "set", value: null, extra: 1 },
    ],
    groupBy: "Status",
    dateBy: null,
    columns: ["Status", 5, "Rating"],
  };
  const spec = readStoredSpec(row);
  assert.deepEqual(spec.conditions.map((c) => [c.property, c.op]), [["Status", "is"], ["Status", "set"]]);
  assert.deepEqual(spec.columns, ["Status", "Rating"]);
  assert.equal(spec.view, "board");
  assert.equal(readStoredSpec({ ...row, view: "gallery" }).view, "table");
  assert.deepEqual(readStoredSpec({ name: "x", view: "table", tag: 5, conditions: "nope", groupBy: 5, dateBy: null, columns: null }).conditions, []);
  assert.equal(readStoredSpec({ name: "x", view: "table", tag: 5, conditions: null, groupBy: null, dateBy: null, columns: [] }).tag, null);
  assert.equal(readStoredSpec({ name: "x", view: "table", tag: null, conditions: Array.from({ length: 500 }, () => ({ property: "a", op: "set", value: null })), groupBy: null, dateBy: null, columns: [] }).conditions.length, MAX_CONDITIONS);
});

test("greater, less, before and after are strict: an equal value does not match", () => {
  const n = note([], { Rating: 4, Due: "2026-12-24" });
  const m = (property: string, op: string, value: unknown) => matches(n, spec({ conditions: [{ property, op, value } as never] }), defs);
  assert.ok(!m("Rating", "gt", 4) && m("Rating", "gt", 3.99));
  assert.ok(!m("Rating", "lt", 4) && m("Rating", "lt", 4.01));
  assert.ok(!m("Due", "before", "2026-12-24") && m("Due", "before", "2026-12-25"));
  assert.ok(!m("Due", "after", "2026-12-24") && m("Due", "after", "2026-12-23"));
});
