import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanPropertyName,
  cleanOptions,
  normalisePropertyValue,
  readProperties,
  propertyFrontMatter,
  MAX_PROPERTY_DEFINITIONS,
  type PropertyDefinitionLike,
} from "@/lib/note-properties";

const def = (type: PropertyDefinitionLike["type"], options: string[] = [], name = "P"): PropertyDefinitionLike => ({ name, type, options });

test("a property name is trimmed, spaces collapsed, 1 to 40 characters, and never a reserved or unsafe key", () => {
  assert.equal(cleanPropertyName("  Reading   status "), "Reading status");
  assert.equal(cleanPropertyName("x".repeat(40)), "x".repeat(40));
  for (const bad of ["", "   ", "x".repeat(41), "a\nb", "a\u0000b", "Title", "TAGS", "created", "Updated", "anamnesis", "favorite", "course", "project", "attachments", "__proto__", "constructor", "prototype", "toString"]) {
    assert.equal(cleanPropertyName(bad), null, JSON.stringify(bad));
  }
  assert.equal(cleanPropertyName(42 as unknown as string), null);
  // Composed and decomposed forms are the same name.
  assert.equal(cleanPropertyName("Cafe\u0301"), "Caf\u00e9");
});

test("select options are trimmed, distinct ignoring case, 1 to 40 characters each and at most 20", () => {
  assert.deepEqual(cleanOptions([" To read ", "reading", "READING", "Done"]), ["To read", "reading", "Done"]);
  assert.equal(cleanOptions([]), null);
  assert.equal(cleanOptions(["", "a"]), null);
  assert.equal(cleanOptions(["x".repeat(41)]), null);
  assert.equal(cleanOptions(Array.from({ length: 21 }, (_, i) => `o${i}`)), null);
  assert.equal(cleanOptions(Array.from({ length: 20 }, (_, i) => `o${i}`))?.length, 20);
  assert.equal(cleanOptions("a" as unknown as string[]), null);
});

test("a text value is trimmed and at most 500 characters; empty clears", () => {
  assert.deepEqual(normalisePropertyValue(def("text"), "  hello "), { ok: true, value: "hello" });
  assert.deepEqual(normalisePropertyValue(def("text"), "   "), { ok: true, value: null });
  assert.deepEqual(normalisePropertyValue(def("text"), null), { ok: true, value: null });
  assert.equal(normalisePropertyValue(def("text"), "x".repeat(501)).ok, false);
  assert.equal(normalisePropertyValue(def("text"), 5).ok, false);
});

test("a number must be finite and within a trillion", () => {
  assert.deepEqual(normalisePropertyValue(def("number"), 4.5), { ok: true, value: 4.5 });
  assert.deepEqual(normalisePropertyValue(def("number"), 0), { ok: true, value: 0 });
  assert.deepEqual(normalisePropertyValue(def("number"), "7"), { ok: true, value: 7 });
  assert.deepEqual(normalisePropertyValue(def("number"), ""), { ok: true, value: null });
  for (const bad of [NaN, Infinity, -Infinity, 1e13, "abc", "1e400", {}, true]) assert.equal(normalisePropertyValue(def("number"), bad).ok, false, String(bad));
});

test("a date is a real yyyy-mm-dd day", () => {
  assert.deepEqual(normalisePropertyValue(def("date"), "2026-12-24"), { ok: true, value: "2026-12-24" });
  assert.deepEqual(normalisePropertyValue(def("date"), ""), { ok: true, value: null });
  for (const bad of ["2026-02-30", "2026-13-01", "24/12/2026", "2026-1-1", "2026-12-24T10:00", "x", 20261224]) assert.equal(normalisePropertyValue(def("date"), bad).ok, false, String(bad));
  assert.equal(normalisePropertyValue(def("date"), "2028-02-29").ok, true);
  assert.equal(normalisePropertyValue(def("date"), "2027-02-29").ok, false);
});

test("a select value must be one of the options, matched ignoring case and stored as the option", () => {
  const select = def("select", ["To read", "Reading", "Done"]);
  assert.deepEqual(normalisePropertyValue(select, "reading"), { ok: true, value: "Reading" });
  assert.deepEqual(normalisePropertyValue(select, ""), { ok: true, value: null });
  assert.equal(normalisePropertyValue(select, "Abandoned").ok, false);
});

test("a checkbox is a boolean; null clears", () => {
  assert.deepEqual(normalisePropertyValue(def("checkbox"), true), { ok: true, value: true });
  assert.deepEqual(normalisePropertyValue(def("checkbox"), false), { ok: true, value: false });
  assert.deepEqual(normalisePropertyValue(def("checkbox"), null), { ok: true, value: null });
  assert.equal(normalisePropertyValue(def("checkbox"), "true").ok, false);
});

test("a link is an http or https address of at most 2,000 characters", () => {
  assert.deepEqual(normalisePropertyValue(def("link"), " https://arxiv.org/abs/1706.03762 "), { ok: true, value: "https://arxiv.org/abs/1706.03762" });
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.org", "arxiv.org/abs/1", "http://", "https://" + "a".repeat(2000) + ".com", "https://a b.com"]) {
    assert.equal(normalisePropertyValue(def("link"), bad).ok, false, bad);
  }
});

test("an unknown type is refused rather than stored", () => {
  assert.equal(normalisePropertyValue({ name: "x", type: "formula" as never, options: [] }, "1").ok, false);
});

test("reading stored properties keeps only values that still fit their definitions, in the definitions' order", () => {
  const defs = [def("select", ["A", "B"], "Status"), def("number", [], "Rating"), def("text", [], "Note")];
  const stored = { Rating: 4, Status: "B", Note: "x", Ghost: "gone", __proto__: "no" };
  assert.deepEqual(readProperties(stored, defs), [
    { name: "Status", value: "B" },
    { name: "Rating", value: 4 },
    { name: "Note", value: "x" },
  ]);
  // A value that no longer fits (an option that was never there) is dropped, not shown.
  assert.deepEqual(readProperties({ Status: "Z", Rating: "high" }, defs), []);
  for (const junk of [null, undefined, "x", 5, [], [1]]) assert.deepEqual(readProperties(junk, defs), []);
});

test("front matter lines for a note's properties: top level, JSON values, no reserved clash", () => {
  const defs = [def("select", ["Done"], "Status"), def("checkbox", [], "Reviewed"), def("date", [], "Due"), def("number", [], "Rating")];
  const lines = propertyFrontMatter({ Status: "Done", Reviewed: true, Due: "2026-12-24", Rating: 5 }, defs);
  assert.deepEqual(lines, ['Status: "Done"', "Reviewed: true", 'Due: "2026-12-24"', "Rating: 5"]);
  assert.deepEqual(propertyFrontMatter(null, defs), []);
  // A name with a colon or a leading symbol is quoted so the line stays one key.
  assert.deepEqual(propertyFrontMatter({ "a: b": "x" }, [def("text", [], "a: b")]), ['"a: b": "x"']);
  // A line break in a value cannot start a second key.
  assert.deepEqual(propertyFrontMatter({ N: "x\ntitle: evil" }, [def("text", [], "N")]), ['N: "x\\ntitle: evil"']);
});

test("the cap on definitions is 30", () => {
  assert.equal(MAX_PROPERTY_DEFINITIONS, 30);
});

import { checkDefinition } from "@/lib/note-properties";

test("a definition is checked the same way for a new property and for a restore's preview", () => {
  assert.deepEqual(checkDefinition({ name: " Status ", type: "select", options: ["A", "a", "B"] }), { ok: true, name: "Status", type: "select", options: ["A", "B"] });
  assert.deepEqual(checkDefinition({ name: "N", type: "text", options: ["ignored"] }), { ok: true, name: "N", type: "text", options: [] });
  for (const bad of [{ name: "Title", type: "text" }, { name: "X", type: "nope" }, { name: "X", type: "select" }, { name: "X", type: "select", options: [] }, { name: 5, type: "text" }, { name: "X", type: 5 }]) {
    assert.equal(checkDefinition(bad as never).ok, false, JSON.stringify(bad));
  }
});
