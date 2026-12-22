import "server-only";
import * as linkRepository from "@/repositories/link-repository";
import * as noteRepository from "@/repositories/note-repository";
import { normalizeTitle, parseWikiLinks } from "@/lib/wiki-links";
import {
  findPlace,
  parseEmbedTargets,
  splitTarget,
  truncateEmbed,
  type LinkTarget,
  type Place,
} from "@/lib/note-places";

// Resolving `[[Note#place]]` links and `![[...]]` embeds to the caller's own
// notes. Every lookup is by the session's userId; nothing here trusts a title or
// an id because it came from a note's text.

/** A link target for each raw `[[...]]` text (keyed by its normalised text), or null when no note matches. */
export async function resolveLinkTargets(
  userId: string,
  raws: string[],
): Promise<Map<string, LinkTarget | null>> {
  const unique = new Map<string, string>();
  for (const raw of raws) if (raw.trim() !== "") unique.set(normalizeTitle(raw), raw.trim());

  // Ask for the whole text first (a title may hold a #) and for the part before the # as well.
  const candidates = new Map<string, string>();
  for (const [key, raw] of unique) {
    candidates.set(key, raw);
    const { title } = splitTarget(raw);
    if (title !== "" && raw.includes("#")) candidates.set(normalizeTitle(title), title);
  }
  const { resolved } = await linkRepository.resolveNoteTitles(userId, [...candidates.values()]);
  const byTitle = new Map(resolved.map((note) => [normalizeTitle(note.title), note]));

  const targets = new Map<string, LinkTarget | null>();
  for (const [key, raw] of unique) {
    const whole = byTitle.get(key);
    if (whole) {
      targets.set(key, { id: whole.id, title: whole.title, place: null });
      continue;
    }
    const { title, place } = splitTarget(raw);
    const part = title === "" ? undefined : byTitle.get(normalizeTitle(title));
    targets.set(key, part ? { id: part.id, title: part.title, place } : null);
  }
  return targets;
}

/** What the reading view needs to show one `![[...]]`. */
export type EmbedView =
  | {
      status: "ok";
      noteId: string;
      title: string;
      place: Place | null;
      markdown: string;
      truncated: boolean;
      /** Links written inside the shown text, resolved like any note's. */
      links: Record<string, LinkTarget | null>;
    }
  | { status: "locked"; noteId: string; title: string }
  | { status: "no-place"; noteId: string; title: string; place: Place }
  | { status: "missing"; label: string };

/**
 * The embeds of `content` (the `![[...]]` lines, at most MAX_EMBEDS), keyed by
 * the normalised text inside the brackets. A locked note is never shown (its
 * text is not read), a note in the trash or another account's is "missing", and
 * the shown text is cut at EMBED_MAX_CHARS. One level only: the text shown here
 * is not searched for further embeds.
 */
export async function resolveEmbeds(userId: string, content: string): Promise<Record<string, EmbedView>> {
  const raws = parseEmbedTargets(content);
  if (raws.length === 0) return {};

  const targets = await resolveLinkTargets(userId, raws);
  const ids = [...new Set([...targets.values()].flatMap((target) => (target ? [target.id] : [])))];
  const notes = new Map((await noteRepository.findNotesForEmbed(userId, ids)).map((note) => [note.id, note]));

  const views: Record<string, EmbedView> = {};
  const shown: { key: string; markdown: string }[] = [];

  for (const raw of raws) {
    const key = normalizeTitle(raw);
    const target = targets.get(key) ?? null;
    const note = target ? notes.get(target.id) : undefined;
    if (!target || !note) {
      views[key] = { status: "missing", label: raw };
      continue;
    }
    if (note.locked) {
      views[key] = { status: "locked", noteId: note.id, title: note.title };
      continue;
    }
    const text = target.place ? findPlace(note.content, target.place) : note.content;
    if (text === null || text.trim() === "") {
      views[key] = target.place
        ? { status: "no-place", noteId: note.id, title: note.title, place: target.place }
        : { status: "missing", label: raw };
      continue;
    }
    const cut = truncateEmbed(text);
    views[key] = {
      status: "ok",
      noteId: note.id,
      title: note.title,
      place: target.place,
      markdown: cut.text,
      truncated: cut.truncated,
      links: {},
    };
    shown.push({ key, markdown: cut.text });
  }

  // One lookup for every link written inside the shown text.
  const inner = [...new Set(shown.flatMap((item) => parseWikiLinks(item.markdown)))];
  if (inner.length > 0) {
    const resolved = await resolveLinkTargets(userId, inner);
    for (const item of shown) {
      const view = views[item.key];
      if (view.status !== "ok") continue;
      for (const raw of parseWikiLinks(item.markdown)) {
        view.links[normalizeTitle(raw)] = resolved.get(normalizeTitle(raw)) ?? null;
      }
    }
  }
  return views;
}
