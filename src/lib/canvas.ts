// Canvas (ROADMAP item 65): a free-form board of cards joined by lines. Pure: no Prisma, no React.
// A card points at a note, a task or an attachment (an image) by id, or holds a short text of its own; nothing about the
// thing it points at is copied onto the board.

import { plainText } from "@/lib/plain-text";
import type { Tone } from "@/lib/palette";

export const CARD_KINDS = ["note", "task", "image", "text"] as const;
export type CardKind = (typeof CARD_KINDS)[number];
export const REF_KINDS = ["note", "task", "image"] as const;
export type RefKind = (typeof REF_KINDS)[number];
export const GROUPS = ["exam", "reading", "later"] as const;
export type Group = (typeof GROUPS)[number];

export const MAX_CANVASES = 20;
export const MAX_CARDS = 100;
export const MAX_LINES = 300;
export const MAX_NAME = 60;
export const MAX_TEXT = 500;
export const MAX_LABEL = 24;
/** The board is this many pixels wide and tall; a card is kept inside it. */
export const MAX_X = 2500;
export const MAX_Y = 2000;
export const CARD_W = 220;
const HEIGHTS: Readonly<Record<CardKind, number>> = { note: 150, task: 136, image: 160, text: 116 };

export function cardHeight(kind: CardKind): number {
  return HEIGHTS[kind];
}

export type Checked<T> = { ok: true; value: T } | { ok: false; message: string };
const good = <T,>(value: T): Checked<T> => ({ ok: true, value });
const bad = (message: string): Checked<never> => ({ ok: false, message });

const CONTROL = /[\u0000-\u001f\u007f]/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRecord = (raw: unknown): raw is Record<string, unknown> => typeof raw === "object" && raw !== null && !Array.isArray(raw);

function tidy(raw: unknown, max: number, what: string, allowEmpty: boolean): Checked<string> {
  if (typeof raw !== "string") return bad(`${what} must be text.`);
  if (CONTROL.test(raw)) return bad(`${what} cannot contain line breaks or control characters.`);
  const value = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (value.length === 0 && !allowEmpty) return bad(`${what} cannot be empty.`);
  if (value.length > max) return bad(`${what} can be at most ${max} characters.`);
  return good(value);
}

export const checkName = (raw: unknown): Checked<string> => tidy(raw, MAX_NAME, "A board name", false);
export const checkLabel = (raw: unknown): Checked<string> => tidy(raw, MAX_LABEL, "A line label", true);

/** `"none"` and `null` both mean no group. */
export function checkGroup(raw: unknown): Checked<Group | null> {
  if (raw === null || raw === "none") return good(null);
  if (typeof raw === "string" && (GROUPS as readonly string[]).includes(raw)) return good(raw as Group);
  return bad("That is not a group.");
}

export type CardInput = { kind: CardKind; refId: string | null; text: string | null };

/** What the browser may send to add a card: exactly a kind and an id, or exactly `text` and its words. Anything else is refused. */
export function checkCardInput(raw: unknown): Checked<CardInput> {
  if (!isRecord(raw) || typeof raw.kind !== "string") return bad("That is not a card.");
  const keys = Object.keys(raw).sort().join(",");
  if ((REF_KINDS as readonly string[]).includes(raw.kind)) {
    if (keys !== "kind,refId") return bad("That is not a card.");
    if (typeof raw.refId !== "string" || !UUID.test(raw.refId)) return bad("That is not a card.");
    return good({ kind: raw.kind as RefKind, refId: raw.refId.toLowerCase(), text: null });
  }
  if (raw.kind === "text") {
    if (keys !== "kind,text") return bad("That is not a card.");
    const text = tidy(raw.text, MAX_TEXT, "A text card", false);
    return text.ok ? good({ kind: "text", refId: null, text: text.value }) : text;
  }
  return bad("That is not a card.");
}

/** A position as a whole number, kept inside the board with the card's own size. */
export function checkPoint(x: unknown, y: unknown, kind: unknown): Checked<{ x: number; y: number }> {
  if (typeof kind !== "string" || !(CARD_KINDS as readonly string[]).includes(kind)) return bad("That is not a card.");
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return bad("That is not a position.");
  const maxX = MAX_X - CARD_W;
  const maxY = MAX_Y - cardHeight(kind as CardKind);
  return good({ x: Math.min(maxX, Math.max(0, Math.round(x))), y: Math.min(maxY, Math.max(0, Math.round(y))) });
}

/** One pair of cards is one line, whichever end it was drawn from. */
export function orderPair(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}

const SLOT_X = CARD_W + 20;
const SLOT_Y = 176;
const MARGIN = 24;
const COLS = Math.floor((MAX_X - MARGIN - CARD_W) / SLOT_X) + 1;
const ROWS = Math.floor((MAX_Y - MARGIN - 160) / SLOT_Y) + 1;

/** The first free place on a grid for a new card. A place counts as taken when a card sits anywhere within half a step of it. */
export function nextSlot(existing: readonly { x: number; y: number }[]): { x: number; y: number } {
  for (let row = 0; row < ROWS; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      const x = MARGIN + col * SLOT_X;
      const y = MARGIN + row * SLOT_Y;
      if (!existing.some((p) => Math.abs(p.x - x) < SLOT_X / 2 && Math.abs(p.y - y) < SLOT_Y / 2)) return { x, y };
    }
  }
  const n = existing.length % (COLS * ROWS);
  return { x: MARGIN + (n % COLS) * SLOT_X, y: MARGIN + Math.floor(n / COLS) * SLOT_Y };
}

/** Free places for several new cards at once: one block, about as wide as it is tall, below the lowest card; single free places if it does not fit there. */
export function blockSlots(existing: readonly { x: number; y: number }[], count: number): { x: number; y: number }[] {
  if (count <= 0) return [];
  const top = existing.length === 0 ? MARGIN : Math.max(...existing.map((p) => p.y)) + SLOT_Y;
  const free = Math.floor((MAX_Y - 160 - top) / SLOT_Y) + 1;
  const cols = Math.max(Math.min(COLS, Math.max(3, Math.ceil(Math.sqrt(count)))), free > 0 ? Math.ceil(count / free) : COLS + 1);
  if (cols <= COLS) return Array.from({ length: count }, (_, i) => ({ x: MARGIN + (i % cols) * SLOT_X, y: top + Math.floor(i / cols) * SLOT_Y }));
  const taken = existing.map((p) => ({ x: p.x, y: p.y }));
  return Array.from({ length: count }, () => {
    const slot = nextSlot(taken);
    taken.push(slot);
    return slot;
  });
}

export type Box = { x: number; y: number; w: number; h: number };

/** The line between the centres of two cards, as a start, a length and an angle in degrees, and its midpoint (where its label sits). */
export function lineSegment(a: Box, b: Box): { x: number; y: number; len: number; deg: number; mx: number; my: number } {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  const bx = b.x + b.w / 2;
  const by = b.y + b.h / 2;
  return { x: ax, y: ay, len: Math.hypot(bx - ax, by - ay), deg: (Math.atan2(by - ay, bx - ax) * 180) / Math.PI, mx: (ax + bx) / 2, my: (ay + by) / 2 };
}

export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 1.5;

/** The zoom that shows every card in a view of the given size: never above 100%, never below 40%, in steps of 5%. */
export function fitZoom(boxes: readonly Box[], viewW: number, viewH: number): number {
  if (boxes.length === 0) return 1;
  const right = Math.max(...boxes.map((b) => b.x + b.w)) + MARGIN;
  const bottom = Math.max(...boxes.map((b) => b.y + b.h)) + MARGIN;
  const z = Math.floor(Math.min(1, viewW / right, viewH / bottom) * 20) / 20;
  return Math.max(MIN_ZOOM, z);
}

/** Whether a card shows up for a search: the words are in its title or excerpt, ignoring case; an empty search shows everything. */
export function cardMatches(query: string, title: string, excerpt: string | null): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  return title.toLowerCase().includes(q) || (excerpt ?? "").toLowerCase().includes(q);
}

/** A short plain-text excerpt of a note for a card (see `plainText`), cut at 120 characters. */
export function excerptOf(markdown: string): string {
  const plain = plainText(markdown);
  return plain.length > 120 ? `${plain.slice(0, 117).trimEnd()}...` : plain;
}

// --- what the page is given ------------------------------------------------------------------------------------------

export type CardView = {
  id: string;
  kind: CardKind;
  x: number;
  y: number;
  w: number;
  h: number;
  group: Group | null;
  /** The colour picked for this card (a tone name), or null for the colour of its kind. */
  color: Tone | null;
  /** The note's or task's title, the image's file name, or a text card's words. */
  title: string;
  /** A note's excerpt; null for a locked note, which is never read. */
  excerpt: string | null;
  /** `gone` when what the card points at is deleted or in the trash; `locked` for a locked note. */
  state: "ok" | "gone" | "locked";
  /** Where the card opens (a note or task page), or null. */
  href: string | null;
  /** A task: whether it is done, and its due date as `yyyy-mm-dd`. */
  done: boolean;
  due: string | null;
  /** An image: the address that serves it. */
  imageUrl: string | null;
};
export type LineView = { id: string; a: string; b: string; label: string };
export type CanvasView = { id: string; name: string; cards: CardView[]; lines: LineView[] };
export type SourceNote = { id: string; title: string; locked: boolean };
export type SourceTask = { id: string; title: string; due: string | null };
export type SourceImage = { id: string; filename: string; noteTitle: string };
export type SourceCollection = { id: string; name: string };
export type Sources = { notes: SourceNote[]; tasks: SourceTask[]; images: SourceImage[]; collections: SourceCollection[] };
/** What adding a collection did: the new cards' ids, how many of its notes were on the board already, and how many did not fit. */
export type CollectionAdded = { board: CanvasView; name: string; added: string[]; already: number; left: number };
export type LinkedNote = { id: string; title: string };

// --- words on a card, shared by the page and the picture of it ---------------------------------------------------------------

export const KIND_WORD = { note: "Note", task: "Task", image: "Image", text: "Text" } as const;
export const GROUP_WORD: Record<Group, string> = { exam: "Exam", reading: "Reading", later: "Later" };

export function kindWord(c: CardView): string {
  const base = c.kind === "note" && c.state === "locked" ? "Note · locked" : KIND_WORD[c.kind];
  return c.group ? `${base} · ${GROUP_WORD[c.group]}` : base;
}

export function dueWord(due: string | null): string {
  if (!due) return "No date";
  const d = new Date(`${due}T00:00:00Z`);
  return `Due ${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}`;
}
