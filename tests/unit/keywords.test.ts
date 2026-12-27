import { test } from "node:test";
import assert from "node:assert/strict";
import { fuse, MAX_TERMS, questionTerms, scoreByWords } from "@/lib/keywords";

const words = (question: string) => questionTerms(question).map((term) => term.word.toLowerCase());
const strong = (question: string) => questionTerms(question).filter((term) => term.strong).map((term) => term.word);

test("the little words of a question are not searched for", () => {
  assert.deepEqual(words("What did I get in lab 7?"), ["7", "lab"]);
  assert.deepEqual(words("What is the what?"), []);
  assert.deepEqual(words("  ?!  "), []);
});

test("codes, numbers and names in the middle of a sentence count as strong", () => {
  assert.deepEqual(strong("How did I fix E1047 with Gokhan?"), ["E1047", "Gokhan"]);
  assert.deepEqual(strong("Bread recipe please"), []);
  assert.deepEqual(strong("where is b214"), ["b214"]);
});

test("a word is taken once, whatever its case, and codes keep their inner marks", () => {
  assert.deepEqual(words("Lab lab LAB"), ["lab"]);
  assert.deepEqual(strong("ask Gokhan, yes gokhan"), ["Gokhan"]);
  assert.deepEqual(words("the nomic-embed-text model, v1.5."), ["v1.5", "nomic-embed-text", "model"]);
  assert.deepEqual(words("Ayşe'nin notu"), ["ayşe", "nin", "notu"]);
});

test("a very long question is cut to a few terms, strong ones first", () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(" ") + " E1047";
  const terms = questionTerms(long);
  assert.equal(terms.length, MAX_TERMS);
  assert.ok(terms.some((term) => term.word === "E1047"));
});

test("100,000 characters of awkward text are read quickly", () => {
  for (const text of ["a-".repeat(50_000), "a".repeat(100_000), "7.".repeat(50_000), "- ".repeat(50_000)]) {
    const start = performance.now();
    questionTerms(text);
    assert.ok(performance.now() - start < 300);
  }
});

const chunk = (id: string, matched: string[]) => ({ id, matched });

test("a chunk with the rare word beats one with the common word", () => {
  const terms = questionTerms("lab with Hana");
  const scored = scoreByWords(terms, new Map([["lab", 50], ["hana", 1]]), 100, [chunk("a", ["lab"]), chunk("b", ["lab", "hana"])]);
  assert.deepEqual(scored.map((entry) => entry.id), ["b"]);
});

test("a word found nowhere counts against a match on the others", () => {
  const terms = questionTerms("What is the melting point of tungsten?");
  assert.deepEqual(scoreByWords(terms, new Map([["point", 10]]), 100, [chunk("a", ["point"])]), []);
});

test("one ordinary word of two is not enough: the missing one weighs more", () => {
  const terms = questionTerms("bake the loaf");
  assert.deepEqual(scoreByWords(terms, new Map([["bake", 1]]), 100, [chunk("a", ["bake"])]), []);
});

test("a code is enough even when both words beside it are found nowhere", () => {
  const terms = questionTerms("What does error E3107 mean?");
  assert.deepEqual(scoreByWords(terms, new Map([["e3107", 1]]), 100, [chunk("a", ["e3107"])]).map((entry) => entry.id), ["a"]);
});

test("a question of only common words is left to meaning", () => {
  const terms = questionTerms("notes about lab");
  assert.deepEqual(scoreByWords(terms, new Map([["notes", 80], ["lab", 90]]), 100, [chunk("a", ["notes", "lab"])]), []);
});

test("fusing puts what both searches found first, then alternates, without repeats", () => {
  assert.deepEqual(fuse([["a", "b", "c"], ["c", "x"]], 4), ["c", "a", "b", "x"]);
  assert.deepEqual(fuse([["a", "b"], []], 6), ["a", "b"]);
  assert.deepEqual(fuse([[], []], 6), []);
  assert.deepEqual(fuse([["a", "b"], ["c", "d"]], 3), ["a", "c", "b"]);
});
