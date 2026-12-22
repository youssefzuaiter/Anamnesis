import { scanFences } from "@/lib/markdown-fences";

// The blocks the note editor can insert ("/" menu and the Insert block button).
// Everything is plain Markdown written into the text box; nothing is stored apart
// from the note's own text. Pure: no React, no DOM.

export type Block = {
  id: string;
  label: string;
  hint: string;
  /** A short mark for the menu row. */
  glyph: string;
  /** What is written. `table` is opened in the table editor instead where one is available. */
  markdown: string;
  /** The placeholder inside `markdown` that is selected after insertion; null puts the caret after the block. */
  select: string | null;
};

export const BLOCKS: readonly Block[] = [
  { id: "heading-1", label: "Heading 1", hint: "A large section title", glyph: "H1", markdown: "# Heading", select: "Heading" },
  { id: "heading-2", label: "Heading 2", hint: "A medium section title", glyph: "H2", markdown: "## Heading", select: "Heading" },
  { id: "heading-3", label: "Heading 3", hint: "A small section title", glyph: "H3", markdown: "### Heading", select: "Heading" },
  { id: "bullets", label: "Bulleted list", hint: "A simple list", glyph: "•", markdown: "- List item", select: "List item" },
  { id: "numbers", label: "Numbered list", hint: "A list in order", glyph: "1.", markdown: "1. First item", select: "First item" },
  { id: "tasks", label: "Task list", hint: "Items you can tick off", glyph: "[ ]", markdown: "- [ ] A task", select: "A task" },
  { id: "quote", label: "Quote", hint: "Set a passage apart", glyph: "\u201C", markdown: "> A quotation", select: "A quotation" },
  { id: "callout-note", label: "Callout: note", hint: "A highlighted aside", glyph: "Note", markdown: "> [!note] Note\n> Write the aside here.", select: "Write the aside here." },
  { id: "callout-tip", label: "Callout: tip", hint: "A helpful hint", glyph: "Tip", markdown: "> [!tip] Tip\n> Write the tip here.", select: "Write the tip here." },
  { id: "callout-warning", label: "Callout: warning", hint: "Something to be careful about", glyph: "Warn", markdown: "> [!warning] Warning\n> Write the warning here.", select: "Write the warning here." },
  { id: "callout-danger", label: "Callout: danger", hint: "Something that can go wrong", glyph: "Stop", markdown: "> [!danger] Danger\n> Write the danger here.", select: "Write the danger here." },
  { id: "toggle", label: "Toggle", hint: "Text that folds open and closed", glyph: ">", markdown: "> [!note]- Toggle title\n> The hidden text.", select: "Toggle title" },
  { id: "table", label: "Table", hint: "Rows and columns, edited as a grid", glyph: "Tbl", markdown: "| Column 1 | Column 2 |\n| --- | --- |\n|  |  |", select: null },
  { id: "embed", label: "Embed a note", hint: "Show another note's text here", glyph: "![[", markdown: "![[Note title]]", select: "Note title" },
  { id: "code", label: "Code block", hint: "Fenced code", glyph: "</>", markdown: "```\ncode\n```", select: "code" },
  { id: "formula", label: "Formula", hint: "A block of maths", glyph: "f(x)", markdown: "$$\nx^2\n$$", select: "x^2" },
  { id: "divider", label: "Divider", hint: "A horizontal line", glyph: "--", markdown: "---", select: null },
];

export const MAX_SLASH_QUERY = 24;
const SLASH_LINE = new RegExp(`^/([A-Za-z0-9 ]{0,${MAX_SLASH_QUERY}})$`);

/**
 * Whether typing at `caret` is a slash command: the text of the caret's line up to
 * the caret is `/` and up to 24 letters, digits or spaces, and the line is not in a
 * fenced code block. `from` is where that line starts (what a pick replaces).
 */
export function slashTrigger(text: string, caret: number): { from: number; query: string } | null {
  if (caret <= 0 || caret > text.length) return null;
  const from = text.lastIndexOf("\n", caret - 1) + 1;
  const match = SLASH_LINE.exec(text.slice(from, caret));
  if (!match) return null;
  if (scanFences(text.slice(0, from).split("\n")).open !== null) return null;
  return { from, query: match[1] };
}

/**
 * The blocks whose name or hint contain `query` (any case): name matches first, then
 * hint-only matches, each in the menu's own order, so "/c" lists Callout and Code
 * before a heading whose hint happens to hold a "c".
 */
export function filterBlocks(query: string): readonly Block[] {
  const q = query.trim().toLowerCase();
  if (q === "") return BLOCKS;
  const byName = BLOCKS.filter((b) => b.label.toLowerCase().includes(q));
  const byHint = BLOCKS.filter((b) => !byName.includes(b) && b.hint.toLowerCase().includes(q));
  return [...byName, ...byHint];
}

/**
 * Writes `block` over text[from, to): on a line of its own with a blank line each
 * side (so a quote, table or list never runs into its neighbour), and a line break
 * after it when it ends the note. Returns the new text and the selection to set:
 * the block's placeholder, or the caret just after the block.
 */
export function insertBlock(
  text: string,
  from: number,
  to: number,
  block: Pick<Block, "markdown" | "select">,
): { text: string; selectStart: number; selectEnd: number } {
  const before = text.slice(0, from);
  const after = text.slice(to);

  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const trail = after === "" ? "\n" : after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";

  const blockStart = from + lead.length;
  const placeholder = block.select === null ? -1 : block.markdown.indexOf(block.select);
  const selectStart = placeholder >= 0 ? blockStart + placeholder : blockStart + block.markdown.length;
  const selectEnd = placeholder >= 0 ? selectStart + (block.select?.length ?? 0) : selectStart;

  return { text: before + lead + block.markdown + trail + after, selectStart, selectEnd };
}
