import { scanFences } from "@/lib/markdown-fences";
import { normalizeTitle } from "@/lib/wiki-links";

// Pointing at a place inside a note, and showing it inside another note.
// Obsidian's syntax, so a vault written there reads here: `[[Note#Heading]]`,
// `[[Note#^id]]`, and `![[...]]` alone on a line to show that place in the page.
// A block is named by ` ^id` at the end of its last line (or alone in the
// paragraph below it). Pure: no React, no database. Every scan is one pass.

/** The most embeds a note is read for; more are left as plain links. */
export const MAX_EMBEDS = 10;
/** The most characters of one place shown inside another note. */
export const EMBED_MAX_CHARS = 4000;

export type Place = { kind: "block"; id: string } | { kind: "heading"; text: string };

/** What a `[[...]]` or `![[...]]` resolved to: a note of the caller's, and the place inside it if one was named. */
export type LinkTarget = { id: string; title: string; place: Place | null };

/** Where a link to `target` goes: the note, and the place in it when there is one. */
export function targetHref(target: Pick<LinkTarget, "id" | "place">): string {
  const base = `/notes/${target.id}`;
  if (!target.place) return base;
  return `${base}#${target.place.kind === "block" ? blockAnchor(target.place.id) : headingAnchor(target.place.text)}`;
}

// An id holds at least one letter, so ordinary text such as "x ^2" is never read as a marker and hidden.
const BLOCK_ID = /^\^((?=[A-Za-z0-9-]{0,39}[A-Za-z])[A-Za-z0-9-]{1,40})$/;
// ` ^id` closing a line (or the whole line); the id is bounded, so this is linear.
const TRAILING_MARKER = /(?:^|[ \t])\^((?=[A-Za-z0-9-]{0,39}[A-Za-z])[A-Za-z0-9-]{1,40})[ \t]*$/;
const EMBED_LINE = /^ {0,3}!\[\[([^\[\]\n]+)\]\][ \t]*$/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*)$/;

/**
 * Splits the inside of a link at its first `#`. The part before is the note's
 * title (empty means "this note"), the part after a place: `^id` for a block,
 * anything else is heading text. Whether a title that itself holds a `#` exists is
 * the caller's question (it asks the database for the whole text first).
 */
export function splitTarget(raw: string): { title: string; place: Place | null } {
  const at = raw.indexOf("#");
  if (at < 0) return { title: raw.trim(), place: null };
  const title = raw.slice(0, at).trim();
  const rest = raw.slice(at + 1).trim();
  if (rest === "") return { title, place: null };
  const block = BLOCK_ID.exec(rest);
  return { title, place: block ? { kind: "block", id: block[1] } : { kind: "heading", text: rest } };
}

/** Targets of `![[...]]` lines (alone on a line, outside code), distinct, at most MAX_EMBEDS. */
export function parseEmbedTargets(content: string): string[] {
  const lines = content.split("\n");
  const { inFence } = scanFences(lines);
  const seen = new Map<string, string>();
  for (let i = 0; i < lines.length && seen.size < MAX_EMBEDS; i++) {
    if (inFence[i]) continue;
    const match = EMBED_LINE.exec(lines[i]);
    if (!match) continue;
    const raw = match[1].trim();
    if (raw === "") continue;
    const key = normalizeTitle(raw);
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()];
}

/** A line's trailing ` ^id`: the text without it, and the id (null when there is none). */
export function stripBlockMarker(line: string): { text: string; id: string | null } {
  const match = TRAILING_MARKER.exec(line);
  if (!match) return { text: line, id: null };
  return { text: line.slice(0, match.index).replace(/[ \t]+$/, ""), id: match[1] };
}

function headingOf(line: string): { level: number; text: string } | null {
  const match = HEADING.exec(line);
  if (!match) return null;
  // A block id after the words (`## Plan ^plan`) names the heading for `[[Note#^plan]]`; it is not part of what a link to the heading says.
  let text = stripBlockMarker(match[2].trimEnd()).text;
  // A closing run of #, as in `## Plan ##`, is not part of the heading.
  let end = text.length;
  while (end > 0 && text[end - 1] === "#") end--;
  if (end < text.length && (end === 0 || text[end - 1] === " " || text[end - 1] === "\t")) text = text.slice(0, end).trimEnd();
  return { level: match[1].length, text };
}

function trimBlankEnds(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start++;
  while (end > start && lines[end - 1].trim() === "") end--;
  return lines.slice(start, end);
}

/** Paragraph-sized blocks (runs of lines between blank lines, a code fence never split), with where each starts. */
function blocksOf(lines: string[], inFence: boolean[]): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === "" && !inFence[i]) {
      if (current.length > 0) blocks.push(current);
      current = [];
    } else {
      current.push(lines[i]);
    }
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}

/**
 * The Markdown at `place` in `content`, or null if it is not there. A heading
 * gives itself and everything under it, down to the next heading of the same or a
 * higher level. A block gives that paragraph, list or table without its marker.
 * Headings and markers inside a code fence do not count.
 */
export function findPlace(content: string, place: Place): string | null {
  const lines = content.split("\n");
  const { inFence } = scanFences(lines);

  if (place.kind === "heading") {
    const wanted = normalizeTitle(place.text);
    for (let i = 0; i < lines.length; i++) {
      if (inFence[i]) continue;
      const head = headingOf(lines[i]);
      if (!head || normalizeTitle(head.text) !== wanted) continue;
      let end = i + 1;
      while (end < lines.length) {
        if (!inFence[end]) {
          const next = headingOf(lines[end]);
          if (next && next.level <= head.level) break;
        }
        end++;
      }
      return trimBlankEnds(lines.slice(i, end)).join("\n");
    }
    return null;
  }

  const blocks = blocksOf(lines, inFence);
  for (let b = 0; b < blocks.length; b++) {
    const block = blocks[b];
    const last = stripBlockMarker(block[block.length - 1]);
    if (last.id !== place.id) continue;
    if (last.text.trim() === "") {
      // The marker stands alone: it names the paragraph above, or the lines before it in this one.
      const own = block.slice(0, -1);
      if (own.length > 0) return trimBlankEnds(own).join("\n");
      return b > 0 ? blocks[b - 1].join("\n") : null;
    }
    return [...block.slice(0, -1), last.text].join("\n");
  }
  return null;
}

/** The id an element carries so `#b-<id>` scrolls to it. */
export const blockAnchor = (id: string) => `b-${id}`;

/** The id a heading carries so `#h-<slug>` scrolls to it. Letters and digits of any script, joined by hyphens. */
export function headingAnchor(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? "h" : `h-${slug}`;
}

/** At most EMBED_MAX_CHARS of `text`, cut at a line break when there is one. */
export function truncateEmbed(text: string): { text: string; truncated: boolean } {
  if (text.length <= EMBED_MAX_CHARS) return { text, truncated: false };
  const head = text.slice(0, EMBED_MAX_CHARS);
  // Cut at a line break only when the next character really is one, so the shown text is a prefix of whole lines.
  const atBreak = text[EMBED_MAX_CHARS] === "\n";
  const cut = atBreak ? EMBED_MAX_CHARS : head.lastIndexOf("\n");
  return { text: cut > 0 ? head.slice(0, cut) : head, truncated: true };
}
