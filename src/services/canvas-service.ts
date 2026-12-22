import { checkTone, type Tone } from "@/lib/palette";
import "server-only";
import { AppError } from "@/lib/api-response";
import {
  CARD_W,
  MAX_CANVASES,
  MAX_CARDS,
  MAX_LINES,
  blockSlots,
  cardHeight,
  checkCardInput,
  checkGroup,
  checkLabel,
  checkName,
  checkPoint,
  excerptOf,
  nextSlot,
  orderPair,
  type CanvasView,
  type CardKind,
  type CardView,
  type CollectionAdded,
  type Group,
  type LinkedNote,
  type Sources,
} from "@/lib/canvas";
import * as repo from "@/repositories/canvas-repository";
import { listCollections, runCollection } from "@/services/collection-service";

/** The most notes one "add the notes this note links to" adds. */
export const MAX_LINKED_ADD = 10;

const NOT_FOUND = () => new AppError("RESOURCE_NOT_FOUND", "That board no longer exists.");
const CARD_NOT_FOUND = () => new AppError("RESOURCE_NOT_FOUND", "That card is not on this board.");
const invalid = (message: string) => new AppError("VALIDATION_ERROR", message);
const idOf = (raw: unknown, miss: () => AppError): string => {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 64) throw miss();
  return raw;
};
/** A due date as the local calendar day it was pinned to (due dates are stored at the end of the local day). */
const day = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null);

export const listCanvases = (userId: string) => repo.listCanvases(userId);

export async function createCanvas(userId: string, rawName: unknown): Promise<{ id: string }> {
  const name = checkName(rawName);
  if (!name.ok) throw invalid(name.message);
  if ((await repo.countCanvases(userId)) >= MAX_CANVASES) throw invalid(`An account can have ${MAX_CANVASES} boards. Delete one first.`);
  return { id: (await repo.createCanvas(userId, name.value)).id };
}

export async function renameCanvas(userId: string, rawId: unknown, rawName: unknown): Promise<void> {
  const id = idOf(rawId, NOT_FOUND);
  const name = checkName(rawName);
  if (!name.ok) throw invalid(name.message);
  if (!(await repo.renameCanvas(userId, id, name.value))) throw NOT_FOUND();
}

export async function deleteCanvas(userId: string, rawId: unknown): Promise<void> {
  if (!(await repo.deleteCanvas(userId, idOf(rawId, NOT_FOUND)))) throw NOT_FOUND();
}

/** The board and what each card shows, resolved now: a note that was renamed shows its new title, a deleted one shows as gone. */
export async function getCanvas(userId: string, rawId: unknown): Promise<CanvasView> {
  const canvas = await repo.getCanvas(userId, idOf(rawId, NOT_FOUND));
  if (!canvas) throw NOT_FOUND();
  return view(userId, canvas.id, canvas.name);
}

async function view(userId: string, canvasId: string, name: string): Promise<CanvasView> {
  const [cards, lines] = await Promise.all([repo.listCards(userId, canvasId), repo.listLines(userId, canvasId)]);
  const refs = (kind: string) => cards.filter((c) => c.kind === kind && c.refId).map((c) => c.refId as string);
  const [notes, tasks, images] = await Promise.all([repo.noteRefs(userId, refs("note")), repo.taskRefs(userId, refs("task")), repo.imageRefs(userId, refs("image"))]);
  const noteBy = new Map(notes.map((n) => [n.id, n]));
  const taskBy = new Map(tasks.map((t) => [t.id, t]));
  const imageBy = new Map(images.map((i) => [i.id, i]));
  const out: CardView[] = cards.map((c) => {
    const kind = c.kind as CardKind;
    const base = { id: c.id, kind, x: c.x, y: c.y, w: CARD_W, h: cardHeight(kind), group: c.group as Group | null, color: c.color as Tone | null, excerpt: null as string | null, state: "ok" as CardView["state"], href: null as string | null, done: false, due: null as string | null, imageUrl: null as string | null };
    if (kind === "text") return { ...base, title: c.text ?? "" };
    if (kind === "note") {
      const n = c.refId ? noteBy.get(c.refId) : undefined;
      if (!n || n.trashed) return { ...base, title: "This note was deleted", state: "gone" };
      return { ...base, title: n.title, href: `/notes/${n.id}`, state: n.locked ? "locked" : "ok", excerpt: n.locked || n.excerpt === null ? null : excerptOf(n.excerpt) };
    }
    if (kind === "task") {
      const t = c.refId ? taskBy.get(c.refId) : undefined;
      if (!t || t.trashed) return { ...base, title: "This task was deleted", state: "gone" };
      return { ...base, title: t.title, href: `/tasks/${t.id}`, done: t.status === "done", due: day(t.dueDate) };
    }
    const i = c.refId ? imageBy.get(c.refId) : undefined;
    if (!i) return { ...base, title: "This image was deleted", state: "gone" };
    return { ...base, title: i.filename, href: `/notes/${i.noteId}`, imageUrl: `/api/attachments/${i.id}` };
  });
  return { id: canvasId, name, cards: out, lines: lines.map((l) => ({ id: l.id, a: l.fromId, b: l.toId, label: l.label })) };
}

async function open(userId: string, rawId: unknown) {
  const canvas = await repo.getCanvas(userId, idOf(rawId, NOT_FOUND));
  if (!canvas) throw NOT_FOUND();
  return canvas;
}

async function assertOwnsRef(userId: string, kind: string, refId: string): Promise<void> {
  const mine = kind === "note" ? await repo.ownsNote(userId, refId) : kind === "task" ? await repo.ownsTask(userId, refId) : await repo.ownsImage(userId, refId);
  if (!mine) throw new AppError("RESOURCE_NOT_FOUND", `That ${kind} no longer exists.`);
}

export async function addCard(userId: string, rawCanvasId: unknown, raw: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const input = checkCardInput(raw);
  if (!input.ok) throw invalid(input.message);
  const { kind, refId, text } = input.value;
  const cards = await repo.listCards(userId, canvas.id);
  if (cards.length >= MAX_CARDS) throw invalid(`A board can hold ${MAX_CARDS} cards.`);
  if (refId) {
    if (cards.some((c) => c.kind === kind && c.refId === refId)) throw invalid("That is already on this board.");
    await assertOwnsRef(userId, kind, refId);
  }
  await repo.createCard(userId, canvas.id, { kind, refId, text, ...nextSlot(cards) });
  return view(userId, canvas.id, canvas.name);
}

export async function moveCard(userId: string, rawCanvasId: unknown, rawCardId: unknown, x: unknown, y: unknown): Promise<void> {
  const canvasId = idOf(rawCanvasId, NOT_FOUND);
  const card = await repo.getCard(userId, canvasId, idOf(rawCardId, CARD_NOT_FOUND));
  if (!card) throw CARD_NOT_FOUND();
  const at = checkPoint(x, y, card.kind);
  if (!at.ok) throw invalid(at.message);
  if (!(await repo.moveCard(userId, canvasId, card.id, at.value.x, at.value.y))) throw CARD_NOT_FOUND();
}

export async function setGroup(userId: string, rawCanvasId: unknown, rawCardId: unknown, rawGroup: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const group = checkGroup(rawGroup);
  if (!group.ok) throw invalid(group.message);
  if (!(await repo.setCardGroup(userId, canvas.id, idOf(rawCardId, CARD_NOT_FOUND), group.value))) throw CARD_NOT_FOUND();
  return view(userId, canvas.id, canvas.name);
}

export async function setColor(userId: string, rawCanvasId: unknown, rawCardId: unknown, rawColor: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const color = checkTone(rawColor);
  if (!color.ok) throw invalid(color.message);
  if (!(await repo.setCardColor(userId, canvas.id, idOf(rawCardId, CARD_NOT_FOUND), color.value))) throw CARD_NOT_FOUND();
  return view(userId, canvas.id, canvas.name);
}

export async function setText(userId: string, rawCanvasId: unknown, rawCardId: unknown, rawText: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const checked = checkCardInput({ kind: "text", text: rawText });
  if (!checked.ok) throw invalid(checked.message);
  if (!(await repo.setCardText(userId, canvas.id, idOf(rawCardId, CARD_NOT_FOUND), checked.value.text as string))) throw CARD_NOT_FOUND();
  return view(userId, canvas.id, canvas.name);
}

export async function removeCard(userId: string, rawCanvasId: unknown, rawCardId: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  if (!(await repo.deleteCard(userId, canvas.id, idOf(rawCardId, CARD_NOT_FOUND)))) throw CARD_NOT_FOUND();
  return view(userId, canvas.id, canvas.name);
}

export async function addLine(userId: string, rawCanvasId: unknown, rawA: unknown, rawB: unknown, rawLabel: unknown = ""): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const a = idOf(rawA, CARD_NOT_FOUND);
  const b = idOf(rawB, CARD_NOT_FOUND);
  if (a === b) throw invalid("A card cannot be joined to itself.");
  const label = checkLabel(rawLabel);
  if (!label.ok) throw invalid(label.message);
  const [one, two] = await Promise.all([repo.getCard(userId, canvas.id, a), repo.getCard(userId, canvas.id, b)]);
  if (!one || !two) throw CARD_NOT_FOUND();
  const [fromId, toId] = orderPair(one.id, two.id);
  if (await repo.findLine(userId, canvas.id, fromId, toId)) throw invalid("Those two cards are already joined.");
  if ((await repo.countLines(userId, canvas.id)) >= MAX_LINES) throw invalid(`A board can hold ${MAX_LINES} lines.`);
  await repo.createLine(userId, canvas.id, fromId, toId, label.value);
  return view(userId, canvas.id, canvas.name);
}

export async function setLineLabel(userId: string, rawCanvasId: unknown, rawLineId: unknown, rawLabel: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const label = checkLabel(rawLabel);
  if (!label.ok) throw invalid(label.message);
  if (!(await repo.setLineLabel(userId, canvas.id, idOf(rawLineId, () => new AppError("RESOURCE_NOT_FOUND", "That line no longer exists.")), label.value))) {
    throw new AppError("RESOURCE_NOT_FOUND", "That line no longer exists.");
  }
  return view(userId, canvas.id, canvas.name);
}

export async function removeLine(userId: string, rawCanvasId: unknown, rawLineId: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  if (!(await repo.deleteLine(userId, canvas.id, idOf(rawLineId, () => new AppError("RESOURCE_NOT_FOUND", "That line no longer exists."))))) {
    throw new AppError("RESOURCE_NOT_FOUND", "That line no longer exists.");
  }
  return view(userId, canvas.id, canvas.name);
}

/** What the "Add a card" panel offers: the caller's own notes, tasks and images that are not on this board yet, matching an optional search. */
export async function sources(userId: string, rawCanvasId: unknown, rawQuery: unknown): Promise<Sources> {
  const canvas = await open(userId, rawCanvasId);
  const query = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 100) : "";
  const cards = await repo.listCards(userId, canvas.id);
  const on = (kind: string) => cards.filter((c) => c.kind === kind && c.refId).map((c) => c.refId as string);
  const [notes, tasks, images, collections] = await Promise.all([
    repo.searchNotes(userId, query, on("note")),
    repo.searchTasks(userId, query, on("task")),
    repo.searchImages(userId, query, on("image")),
    listCollections(userId),
  ]);
  const wanted = query.toLowerCase();
  return {
    notes: notes.map((n) => ({ id: n.id, title: n.title, locked: n.locked })),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, due: day(t.dueDate) })),
    images: images.map((i) => ({ id: i.id, filename: i.filename, noteTitle: i.noteTitle })),
    collections: collections.filter((c) => c.name.toLowerCase().includes(wanted)).map((c) => ({ id: c.id, name: c.name })),
  };
}

/** The notes a note card's note links to that are not on the board yet. */
export async function linkedNotes(userId: string, rawCanvasId: unknown, rawCardId: unknown): Promise<LinkedNote[]> {
  const canvas = await open(userId, rawCanvasId);
  const card = await repo.getCard(userId, canvas.id, idOf(rawCardId, CARD_NOT_FOUND));
  if (!card) throw CARD_NOT_FOUND();
  if (card.kind !== "note" || !card.refId) return [];
  const [links, cards] = await Promise.all([repo.linkedNoteIds(userId, card.refId), repo.listCards(userId, canvas.id)]);
  const on = new Set(cards.filter((c) => c.kind === "note").map((c) => c.refId));
  return links.filter((l) => !on.has(l.id));
}

/** Puts the notes the card's note links to on the board, each joined to the card by a line labelled "links to". All or none. */
export async function addLinkedNotes(userId: string, rawCanvasId: unknown, rawCardId: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  const card = await repo.getCard(userId, canvas.id, idOf(rawCardId, CARD_NOT_FOUND));
  if (!card) throw CARD_NOT_FOUND();
  const missing = (await linkedNotes(userId, canvas.id, card.id)).slice(0, MAX_LINKED_ADD);
  if (missing.length === 0) return view(userId, canvas.id, canvas.name);
  const [cardCount, lineCount] = await Promise.all([repo.countCards(userId, canvas.id), repo.countLines(userId, canvas.id)]);
  if (cardCount + missing.length > MAX_CARDS) throw invalid(`A board can hold ${MAX_CARDS} cards.`);
  if (lineCount + missing.length > MAX_LINES) throw invalid(`A board can hold ${MAX_LINES} lines.`);
  const placed = (await repo.listCards(userId, canvas.id)).map((c) => ({ x: c.x, y: c.y }));
  const at = missing.map((m) => {
    const slot = nextSlot(placed);
    placed.push(slot);
    return { refId: m.id, ...slot };
  });
  await repo.createCardsWithLines(userId, canvas.id, card.id, at, "links to");
  return view(userId, canvas.id, canvas.name);
}

/**
 * Puts every note a collection shows on the board as a card (ROADMAP item 73), newest edit first. Notes already on the board are left
 * where they are; when the board fills up the rest are counted, not added. Only the collection's id comes from the browser.
 */
export async function addCollection(userId: string, rawCanvasId: unknown, collectionId: unknown): Promise<CollectionAdded> {
  const canvas = await open(userId, rawCanvasId);
  const { rows, saved } = await runCollection(userId, collectionId);
  let already = 0;
  let left = 0;
  const added = await repo.addNoteCards(userId, canvas.id, (cards) => {
    const on = new Set(cards.filter((c) => c.kind === "note").map((c) => c.refId));
    const fresh = rows.filter((r) => !on.has(r.id));
    const room = Math.max(0, MAX_CARDS - cards.length);
    if (fresh.length > 0 && room === 0) throw invalid(`This board is full: it can hold ${MAX_CARDS} cards.`);
    already = rows.length - fresh.length;
    const take = fresh.slice(0, room);
    left = fresh.length - take.length;
    const slots = blockSlots(cards, take.length);
    return take.map((r, i) => ({ refId: r.id, ...slots[i] }));
  });
  if (!added) throw NOT_FOUND();
  return { board: await view(userId, canvas.id, canvas.name), name: saved.name, added, already, left };
}

/** Takes several cards off the board at once (the undo of adding a collection). An id that is not on this board is ignored. */
export async function removeCards(userId: string, rawCanvasId: unknown, rawIds: unknown): Promise<CanvasView> {
  const canvas = await open(userId, rawCanvasId);
  if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > MAX_CARDS || !rawIds.every((id) => typeof id === "string" && id.length <= 64)) throw invalid("Those are not cards.");
  await repo.deleteCards(userId, canvas.id, rawIds as string[]);
  return view(userId, canvas.id, canvas.name);
}
