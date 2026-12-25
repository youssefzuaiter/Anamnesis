import "server-only";
import { findNoteTitles } from "@/repositories/note-repository";
import { linkable, type LinkTitle } from "@/lib/link-suggest";
import { normalizeTitle } from "@/lib/wiki-links";

export const MAX_TITLES = 8;

/**
 * The titles to offer for a link being typed: the caller's own live notes, a title that starts with the search first,
 * then the most recently edited. A title two notes share is offered once, as the most recent, which is the one the link opens.
 */
export async function suggestTitles(userId: string, query: string, exceptId: string | null): Promise<LinkTitle[]> {
  const found: LinkTitle[] = [];
  const seen = new Set<string>();
  for (const note of await findNoteTitles(userId, query.trim(), exceptId, 100)) {
    const key = normalizeTitle(note.title);
    if (!linkable(note.title) || seen.has(key)) continue;
    seen.add(key);
    found.push(note);
    if (found.length === MAX_TITLES) break;
  }
  return found;
}
