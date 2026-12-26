import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { remarkPlugins, rehypePlugins } from "@/lib/markdown";
import { collectProblems, markLines } from "@/lib/preview-marks";
import type { Problem } from "@/lib/live-preview";

function render(markdown: string, links: Record<string, unknown> = {}) {
  const problems: Problem[] = [];
  const html = renderToStaticMarkup(
    createElement(
      Markdown,
      { remarkPlugins, rehypePlugins: [markLines, ...rehypePlugins, [collectProblems, { links, problems }]] },
      markdown,
    ),
  );
  return { html, problems };
}

test("every block says which lines it came from", () => {
  const { html } = render("# Title\n\nTwo\nlines\n\n$$\nx\n$$\n\n> [!note] Hi\n> there\n\n| a |\n| - |\n| b |");
  const marks = [...html.matchAll(/<div data-line="(\d+)" data-end="(\d+)">/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(marks, [[1, 1], [3, 4], [6, 8], [10, 11], [13, 15]]);
});

test("list items carry their own lines, nested ones too", () => {
  const { html } = render("- a\n- b\n  - c");
  assert.deepEqual([...html.matchAll(/<li data-line="(\d+)" data-end="(\d+)"/g)].map((m) => `${m[1]}-${m[2]}`), ["1-1", "2-3", "3-3"]);
});

test("a task's box can be pressed, is named by its task and knows its line", () => {
  const { html } = render("Intro\n\n- [ ] Read **chapter** 4\n- [x] Rest\n  - [ ] Deep");
  const boxes = [...html.matchAll(/<input[^>]*>/g)].map((m) => m[0]);
  assert.equal(boxes.length, 3);
  assert.ok(boxes.every((box) => !box.includes("disabled")));
  assert.match(boxes[0], /data-task-line="3"/);
  assert.match(boxes[0], /aria-label="Read chapter 4"/);
  assert.match(boxes[1], /data-task-line="4"/);
  assert.match(boxes[1], /aria-label="Rest"/);
  assert.match(boxes[2], /data-task-line="5"/);
});

test("a formula that cannot be read is reported on its own line", () => {
  const { problems } = render("Fine $x$\nand $\\frac{1$ here\n\n$$\n\\frac{1}{2 \\nabla\n$$");
  assert.deepEqual(problems.map((p) => [p.kind, p.line]), [["formula", 2], ["formula", 4]]);
});

test("a link with no note is reported where the reading view shows it as missing", () => {
  const text = "See [[Here]]\nand [[Gone]] and [[Unread]]\n\n`[[Gone]]`\n\n```\n[[Gone]]\n```\n\n- item [[ gone ]]\n\n![[Gone]]";
  const { problems } = render(text, { here: { id: "1" }, gone: null });
  assert.deepEqual(problems, [
    { kind: "link", line: 2, text: "Gone" },
    { kind: "link", line: 10, text: "gone" },
    { kind: "link", line: 12, text: "Gone" },
  ]);
});
