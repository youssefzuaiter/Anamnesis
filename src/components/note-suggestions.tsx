import { cache } from "react";
import { LinkCard, type LinkRow } from "@/components/link-card";
import { RAIL_CARD } from "@/components/rail-card";
import { RelatedItems } from "@/components/related-items";
import { TabFlag } from "@/components/tab-flag";
import { reasonLine } from "@/lib/link-reason";
import { findMentionsOf, suggestLinks, type LinkSuggestion } from "@/services/link-suggestion-service";
import { findRelated } from "@/services/search-service";

/*
 * What the app works out about a note: links to add, places that mention it, related items. They compare the note with everything else,
 * about half a second at 10,000 notes, so the page puts them in <Suspense> and shows the note without waiting (ROADMAP item 88).
 */

const suggestionRow = (item: LinkSuggestion): LinkRow => ({
  id: item.id,
  title: item.title,
  reason: reasonLine(item.reasons, item.similarity),
  snippet: item.snippet,
});
const mentionRow = (item: LinkSuggestion): LinkRow => ({ id: item.id, title: item.title, reason: null, snippet: item.snippet });

/** Asked by the tab and by the cards; worked out once per page. */
const toReview = cache((userId: string, noteId: string) => Promise.all([suggestLinks(userId, noteId), findMentionsOf(userId, noteId)]));

export async function ReviewFlag({ userId, noteId }: { userId: string; noteId: string }) {
  const [suggestions, mentions] = await toReview(userId, noteId);
  const count = suggestions.length + mentions.length;
  return count > 0 ? <TabFlag text={`${count} to review`} /> : null;
}

export async function NoteSuggestions({ userId, noteId }: { userId: string; noteId: string }) {
  const [[suggestions, mentions], related] = await Promise.all([toReview(userId, noteId), findRelated(userId, "note", noteId, 5)]);
  return (
    <>
      <LinkCard
        key={`suggested-${noteId}`}
        heading="Suggested links"
        buttonLabel="Add link"
        writesInto="this"
        noteId={noteId}
        rows={suggestions.map(suggestionRow)}
      />
      <LinkCard
        key={`mentions-${noteId}`}
        heading="Mentions this note"
        help='Adding a link puts this note under "See also" in that note.'
        buttonLabel="Add link there"
        writesInto="listed"
        noteId={noteId}
        rows={mentions.map(mentionRow)}
      />
      <section className={RAIL_CARD}>
        <RelatedItems items={related} />
      </section>
    </>
  );
}

export function SuggestionsLoading() {
  return (
    <section className={RAIL_CARD} role="status">
      <p className="text-sm text-text-muted">Looking for related notes…</p>
    </section>
  );
}
