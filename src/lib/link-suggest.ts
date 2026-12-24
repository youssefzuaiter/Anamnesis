import { scanFences } from "@/lib/markdown-fences";

// Suggesting note titles while a `[[link]]` is typed (ROADMAP item 80). Pure: no React, no DOM, no database.

export type LinkTitle = { id: string; title: string; locked: boolean };

/** A title is at most 200 characters, so a longer search cannot be one. */
export const MAX_LINK_QUERY = 200;

/**
 * The link being typed at `caret`: `from` is just after its `[[`, `query` the text from there to the caret. Null when
 * the caret is not in an open link on its line, or the line's `[[` is in code.
 */
export function linkTrigger(text: string, caret: number): { from: number; query: string } | null {
  if (caret < 2 || caret > text.length) return null;
  const lineStart = text.lastIndexOf("\n", caret - 1) + 1;
  const line = text.slice(lineStart, caret);
  const open = line.lastIndexOf("[[");
  if (open < 0) return null;
  const query = line.slice(open + 2);
  if (query.length > MAX_LINK_QUERY || /[[\]]/.test(query)) return null;
  // An odd number of backticks before it: the link's brackets are in inline code.
  if ((line.slice(0, open).split("`").length - 1) % 2 === 1) return null;
  if (scanFences(text.slice(0, lineStart).split("\n")).open !== null) return null;
  return { from: lineStart + open + 2, query };
}

/** Writes `title` as the target of the link open at `from`. A link that was already closed keeps its one `]]`. */
export function completeLink(text: string, from: number, caret: number, title: string): { text: string; caret: number } {
  const closed = /^[^[\]\n]*\]\]/.exec(text.slice(caret));
  const rest = text.slice(caret + (closed ? closed[0].length : 0));
  const written = `${text.slice(0, from)}${title}]]`;
  return { text: written + rest, caret: written.length };
}

/** Whether `[[title]]` can be read back as a link (`lib/wiki-links.ts`). */
export const linkable = (title: string): boolean => !/[[\]\n]/.test(title);

/** The answer to an earlier search, narrowed to what is typed now, so an outdated row is never shown or picked. */
export function matching(notes: readonly LinkTitle[], query: string): readonly LinkTitle[] {
  const wanted = query.trim().toLowerCase();
  return notes.filter((note) => note.title.toLowerCase().includes(wanted));
}
