import { ResurfaceButton } from "@/components/resurface-button";
import { resurfaceStatus } from "@/services/note-resurface-service";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserId } from "@/lib/session";
import { getNote } from "@/repositories/note-repository";
import { NoteEditor } from "@/components/note-editor";
import { updateNoteAction, deleteNoteAction } from "@/actions/notes";
import { listProjectOptions } from "@/repositories/project-repository";
import { listCourseOptions } from "@/repositories/course-repository";
import { scopeHref } from "@/lib/assistant-scope";
import { quizHref } from "@/lib/quiz";
import { getSettings } from "@/services/focus-service";
import { FocusTracker } from "@/components/focus-tracker";
import {
  getOutgoingLinks,
  getBacklinks,
} from "@/repositories/link-repository";
import { resolveEmbeds, resolveLinkTargets } from "@/services/embed-service";
import { parseWikiLinks } from "@/lib/wiki-links";
import type { LinkTarget } from "@/lib/note-places";
import { NoteLinks } from "@/components/note-links";
import { listForNote } from "@/repositories/flashcard-repository";
import { CardMaker } from "@/components/card-maker";
import { GenerateCards } from "@/components/generate-cards";
import { NoteView } from "@/components/note-view";
import { NoteContent } from "@/components/note-content";
import { RelatedItems } from "@/components/related-items";
import { SummaryCard } from "@/components/summary-card";
import { LockButton } from "@/components/lock-card";
import { LockedNote } from "@/components/locked-note";
import { unlockedKey } from "@/services/unlock-session";
import { listUserPasskeys, lockViaOf, passkeysForNote, readLocked } from "@/services/note-lock-service";
import { TranslateCard } from "@/components/translate-card";
import { NoteAttachments } from "@/components/note-attachments";
import { listForNote as listAttachments } from "@/repositories/attachment-repository";
import { findRelated } from "@/services/search-service";
import { findMentionsOf, suggestLinks, type LinkSuggestion } from "@/services/link-suggestion-service";
import { LinkCard, type LinkRow } from "@/components/link-card";
import { RAIL_CARD } from "@/components/rail-card";
import { TodoCard } from "@/components/todo-card";
import { proposeTodoTasks } from "@/services/todo-service";
import { reasonLine } from "@/lib/link-reason";
import { normalizeTitle } from "@/lib/wiki-links";
import { PrintButton } from "@/components/print-button";
import { NoteAround } from "@/components/note-around";
import { NoteProperties } from "@/components/note-properties";
import { noteProperties } from "@/services/note-property-service";
import { NoteMoreMenu } from "@/components/note-more-menu";
import { MENU_ITEM } from "@/components/menu-item";
import { citedKeys } from "@/lib/citations";
import { splitPdfPages } from "@/lib/pdf-pages";
import { referencesByKeys } from "@/services/reference-service";
import { citationContext } from "@/components/note-citations";


export const metadata = { title: "Note · Anamnesis" };

const EDITED = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const suggestionRow = (item: LinkSuggestion): LinkRow => ({
  id: item.id,
  title: item.title,
  reason: reasonLine(item.reasons, item.similarity),
  snippet: item.snippet,
});
const mentionRow = (item: LinkSuggestion): LinkRow => ({
  id: item.id,
  title: item.title,
  reason: null,
  snippet: item.snippet,
});

/** The caller's passkeys as the lock screen and the lock settings need them: public facts only, and which ones already open this note. */
async function passkeyRows(userId: string, noteId: string) {
  const [all, enabled] = await Promise.all([listUserPasskeys(userId), passkeysForNote(userId, noteId)]);
  const on = new Set(enabled.map((p) => p.id));
  return all.map((p) => ({ id: p.id, name: p.name, credentialId: p.credentialId, prfSalt: p.prfSalt, enabled: on.has(p.id) }));
}

const whenFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });

export default async function NotePage({ params }: PageProps<"/notes/[id]">) {
  const userId = await requireUserId();
  const { id } = await params;

  const note = await getNote(userId, id);
  if (!note) notFound();

  // A locked note gets its own page, built before anything reads its text: none of the cards below (related notes, summary, cards, tasks from lines)
  // may see ciphertext, and none of them can, because none of them is rendered.
  if (note.locked) {
    const key = await unlockedKey(userId, note.id);
    const opened = key ? await readLocked(userId, note.id, key) : null;
    return (
      <LockedNote
        noteId={note.id}
        title={opened?.title ?? note.title}
        unlocked={opened !== null}
        via={await lockViaOf(userId, note.id)}
        passkeys={await passkeyRows(userId, note.id)}
        text={opened?.text ?? null}
        body={opened ? <NoteContent content={opened.text} links={{}} /> : null}
      />
    );
  }
  const todoTitles = await proposeTodoTasks(userId, note.id);

  const cited = citedKeys(note.content);
  const [projects, courses, outgoing, backlinks, titles, focusSwitches, cards, attachments, references, propertyView, resurface] =
    await Promise.all([
      listProjectOptions(userId),
      listCourseOptions(userId),
      getOutgoingLinks(userId, note.id),
      getBacklinks(userId, note.id),
      Promise.resolve(parseWikiLinks(note.content)),
      getSettings(userId),
      listForNote(userId, note.id),
      listAttachments(userId, note.id),
      referencesByKeys(userId, cited),
      noteProperties(userId, note.id),
      resurfaceStatus(userId, note.id),
    ]);
  const [targets, embeds, related, suggestions, mentions] = await Promise.all([
    resolveLinkTargets(userId, titles),
    resolveEmbeds(userId, note.content),
    findRelated(userId, "note", note.id, 5),
    suggestLinks(userId, note.id),
    findMentionsOf(userId, note.id),
  ]);

  // Normalized title -> id, so the renderer can turn [[Title]] into a real link
  // without re-querying per link.
  const linkTargets: Record<string, LinkTarget | null> = {};
  for (const title of titles) linkTargets[normalizeTitle(title)] = targets.get(normalizeTitle(title)) ?? null;
  const unresolved = titles.filter((title) => !linkTargets[normalizeTitle(title)]);

  const updateThisNote = updateNoteAction.bind(null, note.id);
  const course = courses.find((option) => option.id === note.courseId);
  const project = projects.find((option) => option.id === note.projectId);
  const place = course ? `${course.code} ${course.title}` : project?.title;
  const deleteThisNote = deleteNoteAction.bind(null, note.id);

  const linkCount = outgoing.length + backlinks.length;
  const toReview = suggestions.length + mentions.length;
  const heading = "mb-1.5 text-xs font-semibold text-text-faint";

  return (
    <div className="mx-auto max-w-3xl">
      <article className="min-w-0">
        <nav
          aria-label="Breadcrumb"
          className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] text-text-faint print:hidden"
        >
          <span className="min-w-0 truncate">
            <Link href="/notes" className="font-medium transition-colors hover:text-text">
              Notes
            </Link>
            {place && <span aria-hidden="true"> / </span>}
            {place && <span>{place}</span>}
          </span>
        </nav>

        {/* The few things done to a note often; the rest are under More. New card lives here, not in the cards tab, because its
            selection tray and dialog must stay on screen whichever tab is open. */}
        <div role="group" aria-label="Note actions" className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          <LockButton
            noteId={note.id}
            title={note.title}
            blocked={
              attachments.length > 0
                ? "This note has attached files, which are not encrypted. Remove them to lock it."
                : cards.length > 0
                  ? "Flashcards made from this note hold copies of its text. Delete them to lock it."
                  : null
            }
          />
          <CardMaker noteId={note.id} />
          <ResurfaceButton noteId={note.id} on={resurface.on} when={resurface.nextAt ? whenFormat.format(resurface.nextAt) : null} />
          <span className="ml-auto">
            <NoteMoreMenu>
              <Link href={scopeHref({ kind: "note", id: note.id })} className={MENU_ITEM}>
                {splitPdfPages(note.content) ? "Ask about this paper" : "Ask about this note"}
              </Link>
              <Link href={quizHref({ kind: "note", id: note.id })} className={MENU_ITEM}>
                Quiz me on this note
              </Link>
              <Link href={`/notes/${note.id}/history`} className={MENU_ITEM}>
                History
              </Link>
              <PrintButton className={MENU_ITEM} />
            </NoteMoreMenu>
          </span>
        </div>

        {/* The note is one raised page, so where it stops is plain to see. */}
        <div className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-card sm:p-8 print:border-0 print:p-0 print:shadow-none">
          <NoteView
            draft={{ owner: userId, noteId: note.id }}
            saved={{
              title: note.title,
              content: note.content,
              tags: note.tags.join(", "),
              isFavorite: note.isFavorite,
              projectId: note.projectId,
              courseId: note.courseId,
            }}
            header={
              <>
                <h1 className="break-words text-[26px] font-bold leading-tight text-text sm:text-[32px]">
                  {note.isFavorite && (
                    <>
                      <span aria-hidden="true" className="mr-2 text-accent-ink">
                        ★
                      </span>
                      <span className="sr-only">Favourite: </span>
                    </>
                  )}
                  {note.title}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
                  {place && (
                    <span className="rounded-full bg-accent-soft px-2.5 py-1 text-accent-ink">
                      {place}
                    </span>
                  )}
                  {note.tags.map((name) => (
                    <Link
                      key={name}
                      href={`/notes?tag=${encodeURIComponent(name)}`}
                      className="rounded-full bg-surface-subtle px-2.5 py-1 text-text-muted hover:text-text"
                    >
                      #{name}
                    </Link>
                  ))}
                  <span className="px-1 font-medium text-text-faint">
                    Edited {EDITED.format(note.updatedAt)}
                  </span>
                </div>
                <NoteProperties noteId={note.id} definitions={propertyView.definitions} values={propertyView.values} />
              </>
            }
            body={
              <NoteContent
                content={note.content}
                links={linkTargets}
                embeds={embeds}
                citations={citationContext(references.map((fields) => ({ id: fields.id, fields })), cited)}
              />
            }
            editor={
              <NoteEditor
                action={updateThisNote}
                submitLabel="Save changes"
                draft={{ owner: userId, noteId: note.id }}
                projects={projects}
                courses={courses}
                initial={{
                  title: note.title,
                  content: note.content,
                  tags: note.tags,
                  isFavorite: note.isFavorite,
                  projectId: note.projectId,
                  courseId: note.courseId,
                }}
                onDelete={deleteThisNote}
              />
            }
          />
        </div>

        {focusSwitches.tracking && (
          <FocusTracker
            selector='textarea[name="content"]'
            includeCourse={focusSwitches.includeCourse}
            courseSelector='select[name="courseId"]'
          />
        )}
      </article>

      {/* Everything below is about the note, not part of it. In the DOM it follows the note itself. */}
      <section aria-labelledby="around-heading" className="mt-10 print:hidden">
        <div aria-hidden="true" className="mb-5 flex items-center gap-3 text-xs font-bold tracking-wide text-text-faint">
          <span className="h-px flex-1 bg-border-subtle" />
          END OF NOTE
          <span className="h-px flex-1 bg-border-subtle" />
        </div>
        <h2 id="around-heading" className="text-xl font-bold text-text">
          Around this note
        </h2>
        <p className="mb-3 text-sm text-text-muted">Everything below is about the note, not part of it.</p>

        <NoteAround
          label="Around this note"
          tabs={[
            {
              id: "links",
              label: "Links",
              count: linkCount,
              flag: toReview > 0 ? `${toReview} to review` : null,
              content: (
                <>
                  <section className={RAIL_CARD} aria-label="Links">
                    <NoteLinks outgoing={outgoing} backlinks={backlinks} unresolved={unresolved} />
                  </section>
                  <LinkCard
                    key={`suggested-${note.id}`}
                    heading="Suggested links"
                    buttonLabel="Add link"
                    writesInto="this"
                    noteId={note.id}
                    rows={suggestions.map(suggestionRow)}
                  />
                  <LinkCard
                    key={`mentions-${note.id}`}
                    heading="Mentions this note"
                    help='Adding a link puts this note under "See also" in that note.'
                    buttonLabel="Add link there"
                    writesInto="listed"
                    noteId={note.id}
                    rows={mentions.map(mentionRow)}
                  />
                  <section className={RAIL_CARD}>
                    <RelatedItems items={related} />
                  </section>
                </>
              ),
            },
            {
              id: "cards",
              label: "Cards",
              count: cards.length,
              content: (
                <section className={RAIL_CARD} aria-label="Flashcards">
                  <h2 className={heading}>Flashcards</h2>
                  <GenerateCards noteId={note.id} existing={cards.length} />
                </section>
              ),
            },
            {
              id: "tools",
              label: "Tools",
              flag: todoTitles.length > 0 ? `${todoTitles.length} ${todoTitles.length === 1 ? "task" : "tasks"} found` : null,
              content: (
                <>
                  <section className={RAIL_CARD} aria-label="Summary">
                    <SummaryCard noteId={note.id} />
                  </section>
                  <section className={RAIL_CARD} aria-label="Translate">
                    <TranslateCard noteId={note.id} />
                  </section>
                  {todoTitles.length > 0 && (
                    <section className={RAIL_CARD} aria-label="Tasks from this note">
                      <TodoCard key={note.id} noteId={note.id} titles={todoTitles} />
                    </section>
                  )}
                </>
              ),
            },
            {
              id: "files",
              label: "Files",
              count: attachments.length,
              content: (
                <section className={RAIL_CARD}>
                  <NoteAttachments
                    noteId={note.id}
                    attachments={attachments.map((attachment) => ({
                      id: attachment.id,
                      filename: attachment.filename,
                      mimeType: attachment.mimeType,
                      size: `${Math.max(1, Math.round(attachment.byteSize / 1024))} KB`,
                      isImage: attachment.mimeType.startsWith("image/"),
                    }))}
                  />
                </section>
              ),
            },
          ]}
        />
      </section>
    </div>
  );
}
