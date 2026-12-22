"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  addCardAction,
  addCollectionAction,
  addLineAction,
  addLinkedNotesAction,
  deleteCanvasAction,
  linkedNotesAction,
  moveCardAction,
  removeCardAction,
  removeCardsAction,
  removeLineAction,
  renameCanvasAction,
  setColorAction,
  setGroupAction,
  setLineLabelAction,
  setTextAction,
  sourcesAction,
} from "@/actions/canvas";
import type { ApiResponse } from "@/lib/api-response";
import {
  GROUPS,
  GROUP_WORD,
  KIND_WORD,
  MAX_CARDS,
  MAX_LABEL,
  MAX_NAME,
  MAX_TEXT,
  MAX_X,
  MAX_Y,
  MAX_ZOOM,
  MIN_ZOOM,
  cardMatches,
  checkPoint,
  dueWord,
  fitZoom,
  kindWord,
  lineSegment,
  type CanvasView,
  type CardView,
  type Group,
  type LinkedNote,
  type Sources,
} from "@/lib/canvas";
import { imageFilename } from "@/lib/canvas-image";
import { drawBoard, saveBlob } from "@/components/canvas-image-draw";
import { TONES, kindTone, toneVars, type Tone } from "@/lib/palette";

const TONE_WORD: Record<Tone, string> = { gray: "Gray", teal: "Teal", blue: "Blue", amber: "Amber", red: "Red", plum: "Plum" };

const button = "inline-flex min-h-11 items-center justify-center rounded-lg px-3.5 text-sm font-semibold sm:min-h-9";
const quiet = `${button} border border-border-strong bg-surface text-text hover:bg-surface-subtle disabled:opacity-50`;
const primary = `${button} border border-accent bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50`;
const field = "min-h-11 min-w-0 rounded-lg border border-border-strong bg-surface px-3 text-sm text-text sm:min-h-9";

type Drag = { id: string; sx: number; sy: number; ox: number; oy: number; zoom: number };
type Removed = { card: CardView; lines: { other: string; label: string }[] };

export function CanvasBoard({ initial }: { initial: CanvasView }) {
  const router = useRouter();
  const [view, setView] = useState<CanvasView>(initial);
  const [name, setName] = useState(initial.name);
  const [sel, setSel] = useState<string | null>(null);
  const [mode, setMode] = useState<"board" | "list">("board");
  const [panel, setPanel] = useState<"none" | "add">("none");
  const [linking, setLinking] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [more, setMore] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [removed, setRemoved] = useState<Removed | null>(null);
  /** The cards the last "add a collection" made, while it can still be undone. */
  const [justAdded, setJustAdded] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [sources, setSources] = useState<Sources | null>(null);
  const [sourceQuery, setSourceQuery] = useState("");
  const [newText, setNewText] = useState("");
  const [linked, setLinked] = useState<LinkedNote[]>([]);
  const [textDraft, setTextDraft] = useState<{ id: string; text: string } | null>(null);
  const drag = useRef<Drag | null>(null);
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const sourceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

  const cards = view.cards;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const selected = sel ? (byId.get(sel) ?? null) : null;
  const q = query.trim();
  const hits = cards.filter((c) => cardMatches(q, c.title, c.excerpt)).length;
  const joined = (a: string, b: string) => view.lines.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));

  /** Runs one request. A refusal is shown in words and returns null; nothing is half-applied in the page. */
  async function call<T>(request: Promise<ApiResponse<T>>): Promise<T | null> {
    try {
      const result = await request;
      if (result.success) return result.data;
      setNotice(result.error.message);
    } catch {
      setNotice("Could not reach the server. Try again.");
    }
    return null;
  }

  /** One structural change at a time: a double click must not add a card twice. */
  async function structural(work: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setJustAdded([]);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const adopt = (next: CanvasView) => setView(next);

  async function loadLinked(cardId: string, card: CardView | undefined) {
    if (!card || card.kind !== "note" || card.state !== "ok") {
      setLinked([]);
      return;
    }
    const notes = await call(linkedNotesAction(view.id, cardId));
    setLinked(notes ?? []);
  }

  function select(id: string) {
    setSel(id);
    setPanel("none");
    setLinking(false);
    setTextDraft(null);
    void loadLinked(id, byId.get(id));
  }

  async function loadSources(search: string) {
    const found = await call(sourcesAction(view.id, search));
    if (found) setSources(found);
  }

  function openAdd() {
    if (panel === "add") {
      setPanel("none");
      return;
    }
    setPanel("add");
    setLinking(false);
    void loadSources("");
  }

  function typeSource(value: string) {
    setSourceQuery(value);
    if (sourceTimer.current) clearTimeout(sourceTimer.current);
    sourceTimer.current = setTimeout(() => void loadSources(value), 250);
  }

  async function add(card: unknown, after: string) {
    await structural(async () => {
      const before = new Set(cards.map((c) => c.id));
      const next = await call(addCardAction(view.id, card));
      if (!next) return;
      adopt(next);
      const made = next.cards.find((c) => !before.has(c.id));
      setNotice(after);
      setPanel("none");
      if (made) {
        setSel(made.id);
        setLinked([]);
      }
      setNewText("");
    });
  }

  async function addCollection(id: string) {
    await structural(async () => {
      const done = await call(addCollectionAction(view.id, id));
      if (!done) return;
      const { board, name: from, added, already, left } = done;
      adopt(board);
      setRemoved(null);
      const parts = [added.length > 0 ? `Added ${added.length} ${added.length === 1 ? "note" : "notes"} from “${from}”.` : already > 0 ? `Every note in “${from}” is already on the board.` : `“${from}” has no notes to add.`];
      if (added.length > 0 && already > 0) parts.push(`${already} ${already === 1 ? "was" : "were"} already on the board.`);
      if (left > 0) parts.push(`${left} did not fit: a board can hold ${MAX_CARDS} cards.`);
      setNotice(parts.join(" "));
      if (added.length === 0) return;
      setJustAdded(added);
      setPanel("none");
      setSel(null);
      setLinked([]);
      const box = region.current;
      const height = box?.clientHeight ?? 640;
      const z = fitZoom(board.cards, box?.clientWidth ?? 900, height);
      setZoom(z);
      // A board too tall to fit even at the smallest zoom is scrolled to where the new cards are.
      const bottom = Math.max(...board.cards.map((c) => c.y + c.h)) * z;
      const first = Math.min(...board.cards.filter((c) => added.includes(c.id)).map((c) => c.y)) * z;
      requestAnimationFrame(() => box?.scrollTo({ left: 0, top: bottom <= height ? 0 : Math.max(0, first - 24) }));
    });
  }

  async function undoCollection() {
    const ids = justAdded;
    await structural(async () => {
      const next = await call(removeCardsAction(view.id, ids));
      if (!next) {
        setJustAdded(ids);
        return;
      }
      adopt(next);
      if (sel && ids.includes(sel)) setSel(null);
      setNotice(`Took ${ids.length} ${ids.length === 1 ? "card" : "cards"} off the board again.`);
    });
  }

  async function download() {
    if (drawing) return;
    setDrawing(true);
    try {
      const { blob, missing } = await drawBoard(view);
      const file = imageFilename(view.name);
      saveBlob(blob, file);
      setNotice(`Saved the board as “${file}”.${missing > 0 ? ` ${missing} ${missing === 1 ? "picture" : "pictures"} could not be loaded and ${missing === 1 ? "is" : "are"} left blank.` : ""}`);
    } catch {
      setNotice("Could not make the image. Try again.");
    } finally {
      setDrawing(false);
    }
  }

  // --- moving: local at once, saved when the pointer is let go or a key settles ---------------------------------------

  function placeLocally(id: string, x: number, y: number) {
    setView((v) => ({ ...v, cards: v.cards.map((c) => (c.id === id ? { ...c, x, y } : c)) }));
  }

  async function saveMove(id: string, x: number, y: number, back: { x: number; y: number }) {
    try {
      const result = await moveCardAction(view.id, id, x, y);
      if (!result.success) {
        placeLocally(id, back.x, back.y);
        setNotice(result.error.message);
      }
    } catch {
      placeLocally(id, back.x, back.y);
      setNotice("Could not reach the server. Try again.");
    }
  }

  function gripDown(e: PointerEvent<HTMLButtonElement>, c: CardView) {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that cannot be captured still drags while it stays over the grip.
    }
    drag.current = { id: c.id, sx: e.clientX, sy: e.clientY, ox: c.x, oy: c.y, zoom };
    setSel(c.id);
    setPanel("none");
    setLinking(false);
    void loadLinked(c.id, c);
  }

  function gripMove(e: PointerEvent<HTMLButtonElement>, c: CardView) {
    const d = drag.current;
    if (!d || d.id !== c.id) return;
    const at = checkPoint(d.ox + (e.clientX - d.sx) / d.zoom, d.oy + (e.clientY - d.sy) / d.zoom, c.kind);
    if (at.ok) placeLocally(c.id, at.value.x, at.value.y);
  }

  function gripUp(c: CardView) {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== c.id) return;
    const now = byId.get(c.id);
    if (now && (now.x !== d.ox || now.y !== d.oy)) void saveMove(c.id, now.x, now.y, { x: d.ox, y: d.oy });
  }

  function gripKey(e: KeyboardEvent<HTMLButtonElement>, c: CardView) {
    const step = e.shiftKey ? 48 : 16;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!delta) return;
    e.preventDefault();
    const at = checkPoint(c.x + delta[0], c.y + delta[1], c.kind);
    if (!at.ok) return;
    const back = { x: c.x, y: c.y };
    placeLocally(c.id, at.value.x, at.value.y);
    const pending = saveTimers.current.get(c.id);
    if (pending) clearTimeout(pending);
    saveTimers.current.set(
      c.id,
      setTimeout(() => {
        saveTimers.current.delete(c.id);
        void saveMove(c.id, at.value.x, at.value.y, back);
      }, 350),
    );
  }

  // --- the selected card ---------------------------------------------------------------------------------------------

  async function remove() {
    if (!selected) return;
    const card = selected;
    const lines = view.lines.filter((l) => l.a === card.id || l.b === card.id).map((l) => ({ other: l.a === card.id ? l.b : l.a, label: l.label }));
    await structural(async () => {
      const next = await call(removeCardAction(view.id, card.id));
      if (!next) return;
      adopt(next);
      setSel(null);
      setLinking(false);
      setLinked([]);
      setRemoved({ card, lines });
      setNotice(`Removed “${card.title}” from the board. The ${KIND_WORD[card.kind].toLowerCase()} itself is untouched.`);
    });
  }

  async function undoRemove() {
    const gone = removed;
    if (!gone) return;
    await structural(async () => {
      const c = gone.card;
      const input = c.kind === "text" ? { kind: "text", text: c.title } : { kind: c.kind, refId: c.href ? refOf(c) : null };
      const before = new Set(cards.map((x) => x.id));
      let next = await call(addCardAction(view.id, input));
      if (!next) return;
      const made = next.cards.find((x) => !before.has(x.id));
      if (!made) return;
      await call(moveCardAction(view.id, made.id, c.x, c.y));
      if (c.group) next = (await call(setGroupAction(view.id, made.id, c.group))) ?? next;
      for (const l of gone.lines) {
        if (next.cards.some((x) => x.id === l.other)) next = (await call(addLineAction(view.id, made.id, l.other))) ?? next;
        const line: CanvasView["lines"][number] | undefined = next.lines.find((x) => (x.a === made.id && x.b === l.other) || (x.b === made.id && x.a === l.other));
        if (line && l.label) next = (await call(setLineLabelAction(view.id, line.id, l.label))) ?? next;
      }
      adopt({ ...next, cards: next.cards.map((x) => (x.id === made.id ? { ...x, x: c.x, y: c.y } : x)) });
      setSel(made.id);
      setRemoved(null);
      setNotice("Put the card back with its lines.");
    });
  }

  async function connect(to: string) {
    if (!selected) return;
    const from = selected;
    await structural(async () => {
      const next = await call(addLineAction(view.id, from.id, to));
      if (!next) return;
      adopt(next);
      setLinking(false);
      setNotice(`Connected “${from.title}” to “${byId.get(to)?.title ?? ""}”.`);
    });
  }

  async function setGroup(group: Group | null) {
    if (!selected) return;
    const next = await call(setGroupAction(view.id, selected.id, group ?? "none"));
    if (next) adopt(next);
  }

  async function setColor(color: Tone | null) {
    if (!selected) return;
    const next = await call(setColorAction(view.id, selected.id, color ?? "none"));
    if (next) adopt(next);
  }

  async function saveText(id: string, text: string) {
    setTextDraft(null);
    if (text === byId.get(id)?.title) return;
    const next = await call(setTextAction(view.id, id, text));
    if (next) adopt(next);
  }

  async function labelLine(lineId: string, label: string, current: string) {
    if (label.trim() === current) return;
    const next = await call(setLineLabelAction(view.id, lineId, label));
    if (next) adopt(next);
  }

  async function dropLine(lineId: string, other: string) {
    const next = await call(removeLineAction(view.id, lineId));
    if (next) {
      adopt(next);
      setNotice(`Removed the line to “${other}”. Both cards are still on the board.`);
    }
  }

  async function addLinked() {
    if (!selected) return;
    const card = selected;
    await structural(async () => {
      const next = await call(addLinkedNotesAction(view.id, card.id));
      if (!next) return;
      const added = next.cards.length - cards.length;
      adopt(next);
      setNotice(`Added ${added} linked ${added === 1 ? "note" : "notes"} and joined them to “${card.title}”.`);
      setLinked([]);
    });
  }

  async function rename() {
    const clean = name.trim();
    if (clean === view.name) return;
    const done = await call(renameCanvasAction(view.id, clean));
    if (done === null) {
      setName(view.name);
      return;
    }
    setView((v) => ({ ...v, name: clean }));
    setName(clean);
    router.refresh();
  }

  async function dropBoard() {
    if (!window.confirm(`Delete the board “${view.name}”? Its cards and lines go; no note, task or image is deleted.`)) return;
    const done = await call(deleteCanvasAction(view.id));
    if (done === null) return;
    router.push("/canvas");
    router.refresh();
  }

  function fit() {
    const box = region.current;
    setZoom(fitZoom(cards, box?.clientWidth ?? 900, box?.clientHeight ?? 640));
  }

  const lines = view.lines
    .map((l) => ({ l, a: byId.get(l.a), b: byId.get(l.b) }))
    .filter((x): x is { l: (typeof view.lines)[number]; a: CardView; b: CardView } => !!x.a && !!x.b)
    .map(({ l, a, b }) => ({ ...l, seg: lineSegment(a, b), hot: sel !== null && (l.a === sel || l.b === sel) }));
  const selLines = selected ? view.lines.filter((l) => l.a === selected.id || l.b === selected.id) : [];
  const linkedMissing = linked.filter((n) => !cards.some((c) => c.kind === "note" && c.href === `/notes/${n.id}`));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="canvas-name">
          Board name
        </label>
        <input
          id="canvas-name"
          value={name}
          maxLength={MAX_NAME}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => void rename()}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className="min-h-11 min-w-0 flex-1 basis-56 rounded-lg border border-transparent bg-transparent px-2 text-2xl font-semibold tracking-tight text-text hover:border-border-strong focus:border-border-strong"
        />
        <span className="text-sm text-text-muted">Saved as you go</span>
        <button type="button" onClick={() => void dropBoard()} className={`${quiet} text-danger`}>
          Delete board
        </button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={openAdd} aria-expanded={panel === "add"} className={primary}>
          {panel === "add" ? "Close" : "+ Add a card"}
        </button>
        <div role="group" aria-label="Zoom" className="flex items-center gap-1">
          <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - 0.1) * 10) / 10))} className={`${quiet} min-w-11 text-lg`}>
            −
          </button>
          <span className="min-w-12 text-center text-sm font-semibold" aria-live="polite">
            {Math.round(zoom * 100)}%
          </span>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + 0.1) * 10) / 10))} className={`${quiet} min-w-11 text-lg`}>
            +
          </button>
        </div>
        <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} aria-controls="canvas-more" className={`${quiet} ml-auto sm:hidden`}>
          More
        </button>
        <div id="canvas-more" className={`${more ? "flex" : "hidden"} basis-full flex-wrap items-center gap-2 sm:contents`}>
        <button type="button" onClick={fit} className={quiet}>
          Fit all cards
        </button>
        <button type="button" onClick={() => void download()} disabled={drawing || cards.length === 0} className={quiet}>
          {drawing ? "Drawing…" : "Download image"}
        </button>
        <div className="flex min-w-0 flex-1 basis-44 items-center">
          <label className="sr-only" htmlFor="canvas-find">
            Find a card
          </label>
          <input id="canvas-find" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a card" className={`${field} w-full`} />
        </div>
        <div role="group" aria-label="View" className="flex gap-1">
          {(["board", "list"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)} className={`${button} border ${mode === m ? "border-accent bg-accent text-on-accent" : "border-border-strong bg-surface text-text hover:bg-surface-subtle"}`}>
              {m === "board" ? "Board" : "As a list"}
            </button>
          ))}
        </div>
        </div>
      </div>
      <p className="mb-2 text-sm text-text-muted">
        {cards.length} {cards.length === 1 ? "card" : "cards"} · {view.lines.length} {view.lines.length === 1 ? "line" : "lines"}
        {q && ` · ${hits} ${hits === 1 ? "match" : "matches"}`}. Drag a card by its grip, or focus the grip and use the arrow keys.
      </p>

      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[999_1_34rem]">
          {mode === "board" ? (
            <div ref={region} role="region" aria-label="Board" tabIndex={0} className="relative h-[28rem] overflow-auto rounded-2xl border border-border-subtle bg-surface-subtle sm:h-[40rem]">
              <div style={{ width: MAX_X * zoom, height: MAX_Y * zoom }} className="relative">
                <div
                  style={{ width: MAX_X, height: MAX_Y, transform: `scale(${zoom})`, transformOrigin: "0 0", backgroundImage: "radial-gradient(var(--border-strong) 1px, transparent 1px)", backgroundSize: "24px 24px" }}
                  className="absolute left-0 top-0"
                >
                  {lines.map((l) => (
                    <div
                      key={l.id}
                      aria-hidden="true"
                      style={{ left: l.seg.x, top: l.seg.y - (l.hot ? 1.5 : 1), width: l.seg.len, height: l.hot ? 3 : 2, transform: `rotate(${l.seg.deg}deg)`, transformOrigin: "0 50%" }}
                      className={`absolute rounded-sm ${l.hot ? "bg-accent" : "bg-control"}`}
                    />
                  ))}
                  {lines.filter((l) => l.label).map((l) => (
                    <span key={`t${l.id}`} style={{ left: l.seg.mx, top: l.seg.my }} className="absolute max-w-32 -translate-x-1/2 -translate-y-1/2 truncate rounded-full border border-border-strong bg-surface px-2 py-px text-xs font-semibold text-text">
                      {l.label}
                    </span>
                  ))}
                  {cards.map((c) => (
                    <CardBox
                      key={c.id}
                      card={c}
                      selected={c.id === sel}
                      dimmed={!cardMatches(q, c.title, c.excerpt)}
                      connectable={linking && !!selected && c.id !== selected.id && !joined(selected.id, c.id)}
                      onSelect={() => select(c.id)}
                      onConnect={() => void connect(c.id)}
                      onDown={(e) => gripDown(e, c)}
                      onMove={(e) => gripMove(e, c)}
                      onUp={() => gripUp(c)}
                      onKey={(e) => gripKey(e, c)}
                      fromTitle={selected?.title ?? ""}
                    />
                  ))}
                </div>
              </div>
              {cards.length === 0 && panel !== "add" && (
                <div className="absolute inset-0 flex items-center justify-center p-4">
                  <div className="max-w-sm rounded-2xl border border-dashed border-border-strong bg-surface p-5 text-center">
                    <h2 className="text-lg font-semibold text-text">This board is empty</h2>
                    <p className="mt-1.5 text-sm text-text-muted">Start with a note you already have, a task, or an image. A card only points at it, so nothing is copied.</p>
                    <button type="button" onClick={openAdd} className={`${primary} mt-3`}>
                      Add the first card
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-border-subtle bg-surface px-4 py-1">
              <p className="py-2 text-sm text-text-muted">The same board as a list, for reading with a screen reader or on a small screen. Positions do not matter here; the lines do.</p>
              {cards.length === 0 && <p className="border-t border-border-subtle py-3 text-sm text-text-muted">No cards yet.</p>}
              {cards.map((c) => {
                const others = view.lines.filter((l) => l.a === c.id || l.b === c.id).map((l) => byId.get(l.a === c.id ? l.b : l.a)?.title ?? "");
                return (
                  <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border-subtle py-2">
                    <span className="rounded-full bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-text-muted">{kindWord(c)}</span>
                    <span className="min-w-0 flex-1 basis-40 break-words font-semibold text-text">{c.title}</span>
                    <span className="min-w-0 flex-[2_1_14rem] text-sm text-text-muted">{others.length ? `Connected to: ${others.join(", ")}` : "No lines"}</span>
                    <button type="button" onClick={() => { select(c.id); setMode("board"); }} className={quiet}>
                      Select
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          <p className="mt-2 text-sm text-text-muted">A card shows a note, task or image that lives somewhere else; nothing is copied onto the board. Removing a card removes only the card and its lines.</p>
        </div>

        <aside aria-label="Card details" className="min-w-0 flex-[1_1_18rem]">
          <div role="status" aria-live="polite">
            {notice && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm text-accent-ink">
                <span className="min-w-0 flex-1 basis-40">{notice}</span>
                {justAdded.length > 0 && (
                  <button type="button" onClick={() => void undoCollection()} disabled={busy} className={quiet}>
                    Undo
                  </button>
                )}
                {removed && justAdded.length === 0 && (
                  <button type="button" onClick={() => void undoRemove()} disabled={busy} className={quiet}>
                    Undo
                  </button>
                )}
              </div>
            )}
          </div>
          <div className={`rounded-2xl border border-border-subtle bg-surface p-4 shadow-card ${selected && panel !== "add" ? "max-sm:fixed max-sm:inset-x-2 max-sm:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-sm:z-40 max-sm:max-h-[55dvh] max-sm:overflow-auto" : ""} ${!selected && panel !== "add" ? "max-sm:hidden" : ""}`}>
            {panel === "add" ? (
              <AddPanel
                sources={sources}
                query={sourceQuery}
                onQuery={typeSource}
                newText={newText}
                onNewText={setNewText}
                busy={busy}
                onAdd={(card, after) => void add(card, after)}
                onAddCollection={(id) => void addCollection(id)}
              />
            ) : linking && selected ? (
              <div>
                <h2 className="text-base font-semibold text-text">Connect “{selected.title}”</h2>
                <p className="mb-3 mt-1 text-sm text-text-muted">Pick the card to connect to. Every other card now says “Connect here”.</p>
                <button type="button" onClick={() => setLinking(false)} className={quiet}>
                  Cancel
                </button>
              </div>
            ) : selected ? (
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-text-muted">{kindWord(selected)}</div>
                <h2 className="mb-2 mt-0.5 break-words text-lg font-semibold leading-snug text-text">{selected.title}</h2>
                <div className="mb-3 flex flex-wrap gap-2">
                  {selected.href && selected.state !== "gone" && (
                    <Link href={selected.href} className={primary}>
                      {selected.kind === "task" ? "Open task" : selected.kind === "image" ? "Open its note" : selected.state === "locked" ? "Open (unlock)" : "Open note"}
                    </Link>
                  )}
                  <button type="button" onClick={() => setLinking(true)} disabled={cards.length < 2} className={quiet}>
                    Connect to…
                  </button>
                  <button type="button" onClick={() => void remove()} disabled={busy} className={`${quiet} text-danger`}>
                    Remove from board
                  </button>
                </div>

                {selected.kind === "text" && (
                  <div className="mb-3">
                    <label htmlFor="canvas-text" className="mb-1 block text-xs font-bold uppercase tracking-wide text-text-muted">
                      Words
                    </label>
                    <textarea
                      id="canvas-text"
                      rows={3}
                      maxLength={MAX_TEXT}
                      value={textDraft?.id === selected.id ? textDraft.text : selected.title}
                      onChange={(e) => setTextDraft({ id: selected.id, text: e.target.value })}
                      onBlur={(e) => void saveText(selected.id, e.target.value)}
                      className={`${field} w-full py-2`}
                    />
                  </div>
                )}

                {selected.kind === "note" && selected.state === "ok" && (
                  <div className="mb-3">
                    <div className="mb-1 text-xs font-bold uppercase tracking-wide text-text-muted">Linked notes</div>
                    <p className="mb-1.5 text-sm text-text-muted">
                      {linked.length === 0
                        ? "This note links to no other notes."
                        : linkedMissing.length === 0
                          ? "Every note it links to is already on the board."
                          : `It links to ${linkedMissing.map((n) => n.title).join(" and ")}, not yet on the board.`}
                    </p>
                    <button type="button" onClick={() => void addLinked()} disabled={busy || linkedMissing.length === 0} className={quiet}>
                      {linkedMissing.length === 0 ? "Nothing to add" : `Add ${linkedMissing.length} linked ${linkedMissing.length === 1 ? "note" : "notes"} and connect`}
                    </button>
                  </div>
                )}

                <div className="mb-1 text-xs font-bold uppercase tracking-wide text-text-muted">Group (a word on the card)</div>
                <div role="group" aria-label="Group" className="mb-3 flex flex-wrap gap-1.5">
                  {[null, ...GROUPS].map((g) => (
                    <button key={g ?? "none"} type="button" aria-pressed={selected.group === g} onClick={() => void setGroup(g)} className={`${button} border-2 ${selected.group === g ? "border-accent bg-accent-soft text-accent-ink" : "border-border-strong bg-surface text-text hover:bg-surface-subtle"}`}>
                      {g ? GROUP_WORD[g] : "None"}
                    </button>
                  ))}
                </div>

                <div className="mb-1 text-xs font-bold uppercase tracking-wide text-text-muted">Colour</div>
                <div role="group" aria-label="Card colour" className="mb-3 flex flex-wrap gap-1.5">
                  {[null, ...TONES].map((t) => (
                    <button
                      key={t ?? "auto"}
                      type="button"
                      aria-pressed={selected.color === t}
                      onClick={() => void setColor(t)}
                      style={t ? toneVars(t) : undefined}
                      className={`${button} border-2 ${t ? "" : "bg-surface text-text"} ${selected.color === t ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""} ${t === null ? "border-border-strong" : ""}`}
                    >
                      {t ? TONE_WORD[t] : "By kind"}
                    </button>
                  ))}
                </div>

                <div className="mb-1 text-xs font-bold uppercase tracking-wide text-text-muted">Lines on this card</div>
                {selLines.length === 0 && <p className="text-sm text-text-muted">None yet. Use Connect to… to draw one.</p>}
                {selLines.map((l) => {
                  const other = byId.get(l.a === selected.id ? l.b : l.a)?.title ?? "";
                  return (
                    <div key={`${l.id}:${l.label}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border-subtle py-1">
                      <span className="min-w-0 flex-1 basis-24 break-words text-sm text-text">{other}</span>
                      <label className="sr-only" htmlFor={`l-${l.id}`}>
                        Label for the line to {other}
                      </label>
                      <input id={`l-${l.id}`} defaultValue={l.label} maxLength={MAX_LABEL} placeholder="Label" onBlur={(e) => void labelLine(l.id, e.target.value, l.label)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} className={`${field} basis-24 flex-1`} />
                      <button type="button" aria-label={`Remove the line to ${other}`} onClick={() => void dropLine(l.id, other)} className={quiet}>
                        Remove line
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div>
                <h2 className="text-base font-semibold text-text">Nothing selected</h2>
                <p className="mt-1 text-sm text-text-muted">Tap a card’s title to select it. Then you can open it, connect it to another card, or take it off the board.</p>
              </div>
            )}
          </div>
        </aside>
        {selected && panel !== "add" && <div aria-hidden="true" className="h-[45dvh] basis-full sm:hidden" />}
      </div>
    </div>
  );
}

/** What a card points at is read back from the address the server gave (`/notes/<id>`, `/tasks/<id>`, `/api/attachments/<id>`). */
function refOf(c: CardView): string | null {
  const source = c.imageUrl ?? c.href;
  return source ? (source.split("/").pop() ?? null) : null;
}

type BoxProps = {
  card: CardView;
  selected: boolean;
  dimmed: boolean;
  connectable: boolean;
  fromTitle: string;
  onSelect: () => void;
  onConnect: () => void;
  onDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onMove: (e: PointerEvent<HTMLButtonElement>) => void;
  onUp: () => void;
  onKey: (e: KeyboardEvent<HTMLButtonElement>) => void;
};

function CardBox({ card: c, selected, dimmed, connectable, fromTitle, onSelect, onConnect, onDown, onMove, onUp, onKey }: BoxProps) {
  const gone = c.state === "gone";
  const tone = kindTone(c.kind, c.color);
  return (
    <div
      style={{ left: c.x, top: c.y, width: c.w, height: c.h, backgroundColor: `var(--tone-${tone}-bg)`, ...(selected ? {} : { borderColor: `var(--tone-${tone}-edge)` }) }}
      className={`absolute overflow-hidden rounded-xl border p-3 shadow-card ${selected ? "border-accent ring-4 ring-accent-soft" : ""} ${dimmed ? "opacity-30" : ""}`}
    >
      <span style={{ color: `var(--tone-${tone}-ink)` }} className="absolute left-3 top-3 max-w-[calc(100%-4.5rem)] truncate rounded-full bg-surface px-2 py-px text-xs font-bold">{kindWord(c)}</span>
      <button
        type="button"
        aria-label={`Move ${c.title}. Use the arrow keys, or drag.`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        className="absolute right-0 top-0 flex h-11 w-11 cursor-grab touch-none items-center justify-center text-text-muted"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
          <circle cx="5" cy="3" r="1.4" />
          <circle cx="11" cy="3" r="1.4" />
          <circle cx="5" cy="8" r="1.4" />
          <circle cx="11" cy="8" r="1.4" />
          <circle cx="5" cy="13" r="1.4" />
          <circle cx="11" cy="13" r="1.4" />
        </svg>
      </button>

      {c.kind === "image" && c.imageUrl && !gone && (
        // eslint-disable-next-line @next/next/no-img-element -- a stored attachment served by our own route, at a fixed size
        <img src={c.imageUrl} alt="" loading="lazy" className="mt-7 h-[70px] w-full rounded-lg bg-surface-subtle object-cover" />
      )}
      <button type="button" onClick={onSelect} className={`block w-full text-left ${c.kind === "image" && !gone ? "mt-1.5 text-[13.5px]" : "mt-7 text-[14.5px]"} font-bold leading-snug ${gone ? "text-text-muted" : "text-text"}`}>
        <span className={`${c.kind === "text" ? "line-clamp-3 font-medium" : "line-clamp-2"}`}>{c.title}</span>
      </button>
      {c.kind === "note" && c.excerpt && <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-text-muted">{c.excerpt}</p>}
      {c.kind === "note" && c.state === "locked" && <p className="mt-1 text-[13px] text-text-muted">Text hidden until unlocked.</p>}
      {c.kind === "task" && !gone && (
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-text-muted">
          <span className={`inline-block h-4 w-4 rounded border ${c.done ? "border-accent bg-accent" : "border-control"}`} aria-hidden="true" />
          {c.done ? "Done" : dueWord(c.due)}
        </p>
      )}
      {gone && <p className="mt-1 text-[13px] text-text-muted">Remove this card; the thing it pointed at is gone.</p>}

      {connectable && (
        <button type="button" onClick={onConnect} aria-label={`Connect ${fromTitle} to ${c.title}`} className="absolute inset-0 rounded-xl bg-accent-soft/95 text-[15px] font-bold text-accent-ink">
          Connect here
        </button>
      )}
    </div>
  );
}

function AddPanel({
  sources,
  query,
  onQuery,
  newText,
  onNewText,
  busy,
  onAdd,
  onAddCollection,
}: {
  sources: Sources | null;
  query: string;
  onQuery: (value: string) => void;
  newText: string;
  onNewText: (value: string) => void;
  busy: boolean;
  onAdd: (card: unknown, after: string) => void;
  onAddCollection: (id: string) => void;
}) {
  const row = "mb-1.5 flex min-h-11 w-full items-center rounded-lg border border-border-subtle bg-canvas px-3 text-left text-sm font-semibold text-text hover:bg-surface-subtle disabled:opacity-50 sm:min-h-9";
  const head = "mb-1 mt-3 text-xs font-bold uppercase tracking-wide text-text-muted";
  return (
    <div>
      <h2 className="text-base font-semibold text-text">Add a card</h2>
      <p className="mb-2 mt-1 text-sm text-text-muted">It lands on the first free place. Drag it where you want it.</p>
      <label htmlFor="canvas-source" className="sr-only">
        Search your notes, tasks and images
      </label>
      <input id="canvas-source" type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Search by name" className={`${field} w-full`} />
      {!sources && <p className="mt-3 text-sm text-text-muted">Loading…</p>}
      {sources && (
        <>
          <div className={head}>Notes not yet on the board</div>
          {sources.notes.length === 0 && <p className="text-sm text-text-muted">None{query ? " match" : ""}.</p>}
          {sources.notes.map((n) => (
            <button key={n.id} type="button" disabled={busy} onClick={() => onAdd({ kind: "note", refId: n.id }, `Added the note “${n.title}”. Drag it where you want it.`)} className={row}>
              <span className="truncate">{n.title}</span>
              {n.locked && <span className="ml-2 shrink-0 text-xs font-normal text-text-muted">Locked</span>}
            </button>
          ))}
          {sources.collections.length > 0 && (
            <>
              <div className={head}>Every note in a collection</div>
              {sources.collections.map((c) => (
                <button key={c.id} type="button" disabled={busy} aria-label={`Add every note in ${c.name}`} onClick={() => onAddCollection(c.id)} className={row}>
                  <span className="truncate">{c.name}</span>
                  <span className="ml-auto shrink-0 pl-2 text-xs font-normal text-text-muted">Add all</span>
                </button>
              ))}
            </>
          )}
          <div className={head}>Open tasks</div>
          {sources.tasks.length === 0 && <p className="text-sm text-text-muted">None{query ? " match" : ""}.</p>}
          {sources.tasks.map((t) => (
            <button key={t.id} type="button" disabled={busy} onClick={() => onAdd({ kind: "task", refId: t.id }, `Added the task “${t.title}”. Drag it where you want it.`)} className={row}>
              <span className="truncate">{t.title}</span>
            </button>
          ))}
          <div className={head}>Images from your notes</div>
          {sources.images.length === 0 && <p className="text-sm text-text-muted">None. An image appears here once it is attached to a note.</p>}
          {sources.images.map((i) => (
            <button key={i.id} type="button" disabled={busy} onClick={() => onAdd({ kind: "image", refId: i.id }, `Added the image “${i.filename}”. Drag it where you want it.`)} className={row}>
              <span className="truncate">{i.filename}</span>
              <span className="ml-2 shrink-0 text-xs font-normal text-text-muted">in {i.noteTitle}</span>
            </button>
          ))}
        </>
      )}
      <div className={head}>Something new</div>
      <label htmlFor="canvas-new-text" className="sr-only">
        Text for a new text card
      </label>
      <textarea id="canvas-new-text" rows={2} maxLength={MAX_TEXT} value={newText} onChange={(e) => onNewText(e.target.value)} placeholder="A thought to come back to" className={`${field} w-full py-2`} />
      <button type="button" disabled={busy || newText.trim() === ""} onClick={() => onAdd({ kind: "text", text: newText }, "Added a text card. Click it to edit the words.")} className={`${quiet} mt-1.5`}>
        Add text card
      </button>
    </div>
  );
}
