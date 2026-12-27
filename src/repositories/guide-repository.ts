import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import type { Guide, StepFacts } from "@/lib/guide";
import type { SampleCounts, SampleSet } from "@/lib/sample-data";
import { normalizeTitle, parseWikiLinks, wikiLinkPattern } from "@/lib/wiki-links";

export type Tx = Prisma.TransactionClient;

export const SAMPLE_KINDS = ["note", "task", "event", "course", "assessment", "project", "card"] as const;
export type SampleKind = (typeof SAMPLE_KINDS)[number];

/** The stored columns, for the caller to read leniently. Never creates a profile row. */
export async function getGuideRow(userId: string): Promise<{ areas: string | null; guide: unknown; sampleData: unknown }> {
  const row = await prisma.userProfile.findUnique({ where: { userId }, select: { areas: true, guide: true, sampleData: true } });
  return row ?? { areas: null, guide: null, sampleData: null };
}

/**
 * Runs `work` with the caller's guide columns locked, so that two presses (or two tabs) cannot both add the sample data, and stores what it
 * returns. All of it happens or none.
 */
export async function withGuide<T>(
  userId: string,
  work: (tx: Tx, stored: { guide: unknown; sampleData: unknown }) => Promise<{ guide?: Guide; sampleData?: Prisma.InputJsonObject | null; result: T }>,
): Promise<T> {
  // Not an upsert: Prisma reads first, so two at once would both try to create the row and one would fail.
  await prisma.userProfile.createMany({ data: [{ userId }], skipDuplicates: true });
  return prisma.$transaction(
    async (tx) => {
      const [stored] = await tx.$queryRaw<{ guide: unknown; sampleData: unknown }[]>`
        SELECT "guide", "sampleData" FROM "UserProfile" WHERE "userId" = ${userId} FOR UPDATE`;
      const { guide, sampleData, result } = await work(tx, stored);
      await tx.userProfile.update({
        where: { userId },
        data: {
          ...(guide === undefined ? {} : { guide }),
          ...(sampleData === undefined ? {} : { sampleData: sampleData ?? Prisma.DbNull }),
        },
      });
      return result;
    },
    { timeout: 20_000 },
  );
}

/** Whether the account has nothing at all, the trash included: only then is it a new one. */
export async function hasNothing(userId: string): Promise<boolean> {
  const one = { where: { userId }, select: { id: true } } as const;
  const found = await Promise.all([
    prisma.note.findFirst(one),
    prisma.task.findFirst(one),
    prisma.event.findFirst(one),
    prisma.project.findFirst(one),
    prisma.goal.findFirst(one),
    prisma.course.findFirst(one),
    prisma.collection.findFirst(one),
    prisma.canvas.findFirst(one),
    prisma.conversation.findFirst(one),
    prisma.calendarSubscription.findFirst(one),
  ]);
  return found.every((row) => row === null);
}

/** What the person has done, read from their own rows. The sample rows do not count; `planned` are sample tasks that came with a time. */
export async function stepFacts(userId: string, sampleIds: string[], planned: string[]): Promise<Omit<StepFacts, "practice">> {
  const mine = { userId, deletedAt: null, id: { notIn: sampleIds } };
  const id = { id: true } as const;
  const [note, task, card, plan, ask] = await Promise.all([
    prisma.note.findFirst({ where: mine, select: id }),
    prisma.task.findFirst({ where: { ...mine, dueDate: { not: null } }, select: id }),
    prisma.cardReview.findFirst({ where: { userId }, select: id }),
    prisma.task.findFirst({ where: { userId, deletedAt: null, id: { notIn: planned }, scheduledStart: { not: null } }, select: id }),
    prisma.message.findFirst({ where: { userId, role: "user" }, select: id }),
  ]);
  return { note: note !== null, task: task !== null, card: card !== null, plan: plan !== null, ask: ask !== null };
}

/** A live, unlocked note's text, or null. */
export async function readNoteText(userId: string, id: string, db: Tx = prisma): Promise<string | null> {
  const row = await db.note.findFirst({ where: { userId, id, deletedAt: null, locked: false }, select: { content: true } });
  return row?.content ?? null;
}

/** Whether any of these notes is still there. */
export async function anyNote(userId: string, ids: string[]): Promise<boolean> {
  return (await prisma.note.findFirst({ where: { userId, deletedAt: null, id: { in: ids } }, select: { id: true } })) !== null;
}

/** Titles of the person's own newest notes: what the assistant can be asked about. */
export async function newestTitles(userId: string, without: string[], take: number): Promise<string[]> {
  const rows = await prisma.note.findMany({
    where: { userId, deletedAt: null, locked: false, id: { notIn: without } },
    orderBy: { updatedAt: "desc" },
    take,
    select: { title: true },
  });
  return rows.map((row) => row.title);
}

/** The caller's newest note a card can be written on, or null. */
export async function newestNote(userId: string): Promise<{ id: string; title: string } | null> {
  return prisma.note.findFirst({ where: { userId, deletedAt: null, locked: false }, orderBy: { updatedAt: "desc" }, select: { id: true, title: true } });
}

/** One sample row as it is now: `parts` are the words a person could have changed. */
export type SampleRow = { kind: SampleKind; id: string; parts: string[]; touched: boolean; live: boolean };

const date = (value: Date | null) => value?.toISOString() ?? "";

/** The rows of `ids` that still exist and are the caller's. */
export async function sampleRows(userId: string, ids: string[], db: Tx = prisma): Promise<SampleRow[]> {
  if (ids.length === 0) return [];
  const where = { userId, id: { in: ids } };
  const [notes, tasks, events, courses, assessments, projects, cards] = await Promise.all([
    db.note.findMany({ where, select: { id: true, title: true, content: true, tags: true, deletedAt: true, _count: { select: { attachments: true } } } }),
    db.task.findMany({ where, select: { id: true, title: true, description: true, deletedAt: true, _count: { select: { checklistItems: true } } } }),
    db.event.findMany({ where, select: { id: true, title: true, description: true, location: true } }),
    db.course.findMany({ where, select: { id: true, code: true, title: true, deletedAt: true } }),
    db.assessment.findMany({ where, select: { id: true, title: true, weight: true, score: true, dueDate: true } }),
    db.project.findMany({ where, select: { id: true, title: true, deletedAt: true } }),
    db.flashcard.findMany({ where, select: { id: true, question: true, answer: true } }),
  ]);
  const row = (kind: SampleKind, id: string, parts: string[], live = true, touched = false): SampleRow => ({ kind, id, parts, live, touched });
  return [
    ...notes.map((n) => row("note", n.id, [n.title, n.content, n.tags.join(",")], n.deletedAt === null, n._count.attachments > 0)),
    ...tasks.map((t) => row("task", t.id, [t.title, t.description ?? ""], t.deletedAt === null, t._count.checklistItems > 0)),
    ...events.map((e) => row("event", e.id, [e.title, e.description ?? "", e.location ?? ""])),
    ...courses.map((c) => row("course", c.id, [c.code, c.title], c.deletedAt === null)),
    ...assessments.map((a) => row("assessment", a.id, [a.title, String(a.weight), String(a.score), date(a.dueDate)])),
    ...projects.map((p) => row("project", p.id, [p.title], p.deletedAt === null)),
    ...cards.map((c) => row("card", c.id, [c.question, c.answer])),
  ];
}

export function countLive(rows: SampleRow[]): SampleCounts {
  const of = (kind: SampleKind) => rows.filter((row) => row.kind === kind && row.live).length;
  return { notes: of("note"), tasks: of("task"), events: of("event"), courses: of("course"), projects: of("project"), cards: of("card") };
}

/** Writes a sample set as the caller's own rows and returns their ids by kind, notes in the set's order. */
export async function insertSample(tx: Tx, userId: string, set: Omit<SampleSet, "course" | "project"> & Partial<SampleSet>, now: Date): Promise<{ kind: SampleKind; id: string }[]> {
  // A sample title the person already uses gets a suffix, so their own [[links]] never open the sample.
  const taken = new Set(
    (await tx.note.findMany({
      where: { userId, deletedAt: null, OR: set.notes.map((n) => ({ title: { equals: n.title, mode: "insensitive" as const } })) },
      select: { title: true },
    })).map((n) => normalizeTitle(n.title)),
  );
  const nameOf = (title: string) => (taken.has(normalizeTitle(title)) ? `${title} (sample)` : title);

  const courseId = set.course ? randomUUID() : null;
  const projectId = set.project ? randomUUID() : null;
  const under = (where: "course" | "project" | null) => ({ courseId: where === "course" ? courseId : null, projectId: where === "project" ? projectId : null });
  const made: { kind: SampleKind; id: string }[] = [];
  const track = <T extends { id: string }>(kind: SampleKind, rows: T[]): T[] => {
    made.push(...rows.map((r) => ({ kind, id: r.id })));
    return rows;
  };

  if (set.course && courseId) {
    const { code, title, term, exam, examTitle, examWeight } = set.course;
    await tx.course.createMany({ data: track("course", [{ id: courseId, userId, code, title, term }]) });
    await tx.assessment.createMany({ data: track("assessment", [{ id: randomUUID(), userId, courseId, title: examTitle, weight: examWeight, dueDate: exam }]) });
  }
  if (set.project && projectId) {
    const own = set.tasks.filter((t) => t.under === "project");
    const progress = own.length === 0 ? 0 : Math.round((own.filter((t) => t.status === "done").length / own.length) * 100);
    await tx.project.createMany({ data: track("project", [{ id: projectId, userId, title: set.project.title, category: set.project.category, progress }]) });
  }

  const notes = track("note", set.notes.map((n, i) => ({
    id: randomUUID(),
    userId,
    title: nameOf(n.title),
    content: n.content.replace(wikiLinkPattern(), (_, title: string) => `[[${nameOf(title)}]]`),
    tags: n.tags,
    ...under(n.under),
    // Lists show the newest first: the set's order, from its last note, the practice note, back.
    updatedAt: new Date(now.getTime() - (set.notes.length - 1 - i) * 60_000),
  })));
  await tx.note.createMany({ data: notes });
  const byTitle = new Map(notes.map((n) => [normalizeTitle(n.title), n.id]));
  await tx.entityLink.createMany({
    data: notes.flatMap((n) =>
      parseWikiLinks(n.content).flatMap((title) => {
        const targetId = byTitle.get(normalizeTitle(title));
        return targetId ? [{ userId, sourceType: "note", sourceId: n.id, targetType: "note", targetId }] : [];
      }),
    ),
  });

  await tx.task.createMany({
    data: track("task", set.tasks.map((t) => ({
      id: randomUUID(),
      userId,
      title: t.title,
      description: t.description,
      dueDate: t.due,
      estimatedMinutes: t.minutes,
      priority: t.priority,
      status: t.status,
      completedAt: t.status === "done" ? now : null,
      scheduledStart: t.block?.start ?? null,
      scheduledEnd: t.block?.end ?? null,
      tags: [],
      ...under(t.under),
    }))),
  });
  await tx.event.createMany({
    data: track("event", set.events.map((e) => ({
      id: randomUUID(), userId, title: e.title, description: e.description, startTime: e.start, endTime: e.end, location: e.location, ...under(e.under),
    }))),
  });
  await tx.flashcard.createMany({
    data: track("card", set.cards.map((c) => ({
      id: randomUUID(), userId, noteId: byTitle.get(normalizeTitle(nameOf(c.note))) ?? null, question: c.question, answer: c.answer, dueAt: now,
    }))),
  });
  return made;
}

/** Which of these courses and projects hold something of the person's own: they are never taken away. */
export async function placesInUse(tx: Tx, userId: string, places: string[], sampleIds: string[]): Promise<Set<string>> {
  if (places.length === 0) return new Set();
  const mine = { userId, id: { notIn: sampleIds }, OR: [{ courseId: { in: places } }, { projectId: { in: places } }] };
  const select = { courseId: true, projectId: true } as const;
  const [notes, tasks, events, assessments] = await Promise.all([
    tx.note.findMany({ where: { ...mine, deletedAt: null }, select }),
    tx.task.findMany({ where: { ...mine, deletedAt: null }, select }),
    tx.event.findMany({ where: mine, select }),
    tx.assessment.findMany({ where: { userId, id: { notIn: sampleIds }, courseId: { in: places } }, select: { courseId: true } }),
  ]);
  return new Set([...notes, ...tasks, ...events].flatMap((r) => [r.courseId, r.projectId]).concat(assessments.map((a) => a.courseId)).filter((id): id is string => id !== null));
}

/**
 * Deletes sample rows for good. A card the person wrote on one of these notes stays, without its note; a note that is paired with a file in a sync
 * folder goes to the trash instead, because the next sync would bring the file back as a new note. Returns the stored files that no row names any
 * more, and the goals and projects whose progress has to be worked out again.
 */
export async function deleteSample(
  tx: Tx,
  userId: string,
  gone: Record<SampleKind, string[]>,
  now: Date,
): Promise<{ files: string[]; goals: string[]; projects: string[] }> {
  const paired = (await tx.noteSync.findMany({ where: { userId, noteId: { in: gone.note } }, select: { noteId: true } })).map((r) => r.noteId);
  const notes = gone.note.filter((id) => !paired.includes(id));
  const [files, tasks, projects] = await Promise.all([
    tx.attachment.findMany({ where: { userId, noteId: { in: notes } }, select: { storageKey: true } }),
    tx.task.findMany({ where: { userId, id: { in: gone.task } }, select: { goalId: true, projectId: true } }),
    tx.project.findMany({ where: { userId, id: { in: gone.project } }, select: { goalId: true } }),
  ]);

  await tx.flashcard.deleteMany({ where: { userId, id: { in: gone.card } } });
  await tx.flashcard.updateMany({ where: { userId, noteId: { in: notes } }, data: { noteId: null } });
  await tx.entityLink.deleteMany({
    where: { userId, OR: [{ sourceType: "note", sourceId: { in: gone.note } }, { targetType: "note", targetId: { in: gone.note } }] },
  });
  await tx.workspaceEmbedding.deleteMany({ where: { userId, sourceId: { in: Object.values(gone).flat() } } });
  await tx.note.updateMany({ where: { userId, id: { in: paired } }, data: { deletedAt: now } });
  await tx.note.deleteMany({ where: { userId, id: { in: notes } } });
  await tx.task.deleteMany({ where: { userId, id: { in: gone.task } } });
  await tx.event.deleteMany({ where: { userId, id: { in: gone.event } } });
  await tx.assessment.deleteMany({ where: { userId, id: { in: gone.assessment } } });
  await tx.course.deleteMany({ where: { userId, id: { in: gone.course } } });
  await tx.project.deleteMany({ where: { userId, id: { in: gone.project } } });

  const some = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => id !== null))];
  return {
    files: files.map((f) => f.storageKey),
    goals: some([...tasks, ...projects].map((r) => r.goalId)),
    projects: some(tasks.map((t) => t.projectId)).filter((id) => !gone.project.includes(id)),
  };
}

/** Drops vectors of these rows that were deleted while they were being indexed. */
export async function dropStrayVectors(userId: string, ids: string[]): Promise<void> {
  const here = new Set((await sampleRows(userId, ids)).filter((row) => row.live).map((row) => row.id));
  await prisma.workspaceEmbedding.deleteMany({ where: { userId, sourceId: { in: ids.filter((id) => !here.has(id)) } } });
}
