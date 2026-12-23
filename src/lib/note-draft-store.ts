// The browser's side of drafts: `localStorage`, the listeners that redraw a notice, and the places that must not be
// written to. Every function is safe where storage is off: reading finds nothing and writing says it failed.
import {
  clearDrafts,
  countDrafts,
  draftKey,
  newestNewDraft,
  parseDraft,
  pruneDrafts,
  removeDraftsOf,
  writeDraft,
  type Draft,
} from "@/lib/note-draft";

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/**
 * Notes that were locked or deleted, or all of them (`ALL`) after signing out. An editor writes its text once more when it
 * leaves the page, which would put back what was just removed; opening an editor again lifts it.
 */
const refused = new Set<string>();
const ALL = "*";

/** The same for the other tabs: one of them may have the note open, and would write it out as it closes. */
const channel = typeof window === "undefined" || !("BroadcastChannel" in window) ? null : new BroadcastChannel("anamnesis-drafts");
channel?.addEventListener("message", ({ data }) => {
  if (typeof data !== "string") return;
  refused.add(data);
  changed();
});

function refuse(place: string): void {
  refused.add(place);
  channel?.postMessage(place);
}

function attempt<T>(task: (storage: Storage) => T, otherwise: T): T {
  try {
    return task(window.localStorage);
  } catch {
    return otherwise;
  }
}

export function subscribeDrafts(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The stored text, unparsed, so that an unchanged draft is the same value to React. */
export function rawDraft(owner: string, place: string): string | null {
  return attempt((storage) => storage.getItem(draftKey(owner, place)), null);
}

export function loadDraft(owner: string, place: string): Draft | null {
  return parseDraft(rawDraft(owner, place));
}

export function newestNewPlace(owner: string, except: string): string | null {
  return attempt((storage) => newestNewDraft(storage, owner, except)?.place ?? null, null);
}

export function openDrafts(place: string): void {
  refused.delete(ALL);
  refused.delete(place);
  attempt((storage) => pruneDrafts(storage, Date.now()), undefined);
}

export function keepDraft(owner: string, place: string, draft: Draft): boolean {
  if (refused.has(ALL) || refused.has(place)) return false;
  const kept = attempt((storage) => writeDraft(storage, draftKey(owner, place), draft), false);
  changed();
  return kept;
}

export function dropDraft(owner: string, place: string): void {
  attempt((storage) => storage.removeItem(draftKey(owner, place)), undefined);
  changed();
}

/** For a locked or deleted note. */
export function forgetDrafts(place: string): void {
  refuse(place);
  attempt((storage) => removeDraftsOf(storage, place), undefined);
  changed();
}

/**
 * Asked before signing out: unsaved text is readable by the next person at this browser, so it goes, but not silently.
 * False means the person chose to stay.
 */
export function clearDraftsToSignOut(): boolean {
  const count = attempt(countDrafts, 0);
  const what = count === 1 ? "an unsaved note" : `${count} unsaved notes`;
  if (count > 0 && !window.confirm(`This browser is keeping ${what}. Signing out deletes that text. Sign out anyway?`)) return false;
  refuse(ALL);
  attempt(clearDrafts, undefined);
  changed();
  return true;
}

// Text on screen that the browser would not keep: leaving the editor then really does lose it.
let unkept = false;
export function setUnkeptText(next: boolean): void {
  unkept = next;
}
export function hasUnkeptText(): boolean {
  return unkept;
}

const WHEN = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const draftTime = (at: number) => WHEN.format(at);
