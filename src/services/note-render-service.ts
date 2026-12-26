import "server-only";
import { citedKeys } from "@/lib/citations";
import type { LinkTarget } from "@/lib/note-places";
import { normalizeTitle, parseWikiLinks } from "@/lib/wiki-links";
import { resolveEmbeds, resolveLinkTargets } from "@/services/embed-service";
import { referencesByKeys } from "@/services/reference-service";

/** Everything of the caller's own that a note's text points at, looked up once: the note's page and the preview beside the text box draw the same thing. */
export async function readingContext(userId: string, content: string) {
  const titles = parseWikiLinks(content);
  const cited = citedKeys(content);
  const [targets, embeds, references] = await Promise.all([
    resolveLinkTargets(userId, titles),
    resolveEmbeds(userId, content),
    referencesByKeys(userId, cited),
  ]);

  // Normalized title -> note, so the renderer can turn [[Title]] into a real link without a query for each.
  const links: Record<string, LinkTarget | null> = {};
  for (const title of titles) links[normalizeTitle(title)] = targets.get(normalizeTitle(title)) ?? null;
  return { links, unresolved: titles.filter((title) => !links[normalizeTitle(title)]), embeds, references, cited };
}
