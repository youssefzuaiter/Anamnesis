import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { remarkPlugins, rehypePlugins } from "@/lib/markdown";

function render(markdown: string): string {
  return renderToStaticMarkup(
    createElement(Markdown, { remarkPlugins, rehypePlugins }, markdown),
  );
}

test("a [!note] quote becomes a callout that names its kind in words", () => {
  const html = render("> [!note] Check the date\n> The paper is from 2017.");
  assert.match(html, /<div[^>]*data-callout="note"/);
  assert.match(html, /data-callout-kind[^>]*>Note</);
  assert.match(html, /Check the date/);
  assert.match(html, /The paper is from 2017\./);
  assert.ok(!html.includes("[!note]"));
  assert.ok(!html.includes("<blockquote"));
});

test("a callout with no title still shows its kind as the title", () => {
  const html = render("> [!warning]\n> Careful.");
  assert.match(html, /data-callout="warning"/);
  assert.match(html, /data-callout-title[^>]*>[^]*Warning/);
  assert.match(html, /Careful\./);
});

test("the four kinds, in any letter case", () => {
  for (const kind of ["note", "tip", "warning", "danger"]) {
    assert.match(render(`> [!${kind.toUpperCase()}] T\n> x`), new RegExp(`data-callout="${kind}"`));
  }
});

test("a kind the app does not know stays an ordinary quote", () => {
  const html = render("> [!bogus] Title\n> body");
  assert.ok(html.includes("<blockquote"));
  assert.ok(!html.includes("data-callout"));
  assert.ok(html.includes("[!bogus]"));
});

test("a plain quote and a quote that only mentions the marker are untouched", () => {
  assert.ok(render("> just a quote").includes("<blockquote"));
  assert.ok(render("> see [!note] later").includes("<blockquote"));
  assert.ok(render("[!note] not in a quote").includes("[!note]"));
});

test("a minus makes a toggle that starts closed, a plus one that starts open", () => {
  const closed = render("> [!note]- Why it matters\n> Hidden text.");
  assert.match(closed, /<details[^>]*data-callout="note"/);
  assert.ok(!/<details[^>]* open/.test(closed));
  assert.match(closed, /<summary/);
  assert.match(closed, /Why it matters/);
  assert.match(closed, /Hidden text\./);

  const open = render("> [!tip]+ Open one\n> Visible text.");
  assert.match(open, /<details[^>]* open/);
});

test("a callout with no body, and one whose body has several paragraphs and lists", () => {
  assert.match(render("> [!tip] Only a title"), /data-callout="tip"/);
  const html = render("> [!danger] Title\n> first\n>\n> - a\n> - b\n>\n> last");
  assert.match(html, /data-callout="danger"/);
  assert.match(html, /<li>a<\/li>/);
  assert.match(html, /last/);
});

test("inline Markdown works in the title and the body, and nothing becomes HTML", () => {
  const html = render("> [!note] A **bold** title with $x^2$\n> body with `code` and <script>alert(1)</script>");
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /class="katex"/);
  assert.match(html, /<code>code<\/code>/);
  assert.ok(!html.includes("<script>"));
});

test("a callout inside a list item and a callout inside a callout", () => {
  assert.match(render("- item\n\n  > [!tip] In a list\n  > text"), /data-callout="tip"/);
  const nested = render("> [!note] Outer\n> > [!warning] Inner\n> > text");
  assert.match(nested, /data-callout="note"/);
  assert.match(nested, /data-callout="warning"/);
});

test("a callout inside a code fence is code, not a callout", () => {
  const html = render("```\n> [!note] Title\n> body\n```");
  assert.ok(!html.includes("data-callout"));
});

test("a marker alone on the first line with the body starting on the next", () => {
  const html = render("> [!note]-\n> body");
  assert.match(html, /<details[^>]*data-callout="note"/);
  assert.match(html, /body/);
});

test("a hostile text of many markers renders fast", () => {
  const text = "> [!note]- t\n> x\n\n".repeat(3000);
  const start = Date.now();
  const html = render(text);
  assert.ok(Date.now() - start < 3000, "took too long");
  assert.equal(html.split("data-callout=\"note\"").length - 1, 3000);
  const long = "> [!" + "a".repeat(100_000) + "]\n> x";
  const t2 = Date.now();
  render(long);
  assert.ok(Date.now() - t2 < 1000);
});
