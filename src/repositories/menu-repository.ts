import "server-only";
import { prisma } from "@/lib/prisma";
import { parseHidden } from "@/lib/menu";
import { liveCards } from "@/repositories/flashcard-repository";

/** The pages the caller hid from the menu. Never creates a profile row. */
export async function getHiddenPages(userId: string): Promise<string[]> {
  const row = await prisma.userProfile.findUnique({ where: { userId }, select: { hiddenPages: true } });
  return parseHidden(row?.hiddenPages);
}

export async function setHiddenPages(userId: string, hiddenPages: string[]): Promise<void> {
  await prisma.userProfile.upsert({ where: { userId }, create: { userId, hiddenPages }, update: { hiddenPages } });
}

/** Of the pages that only show what the person put there, the ones with nothing in them. The trash does not count. */
export async function emptyPages(userId: string): Promise<string[]> {
  const live = { where: { userId, deletedAt: null }, select: { id: true } } as const;
  const own = { where: { userId }, select: { id: true } } as const;
  const found = await Promise.all([
    prisma.collection.findFirst(own),
    prisma.canvas.findFirst(own),
    prisma.project.findFirst(live),
    prisma.goal.findFirst(live),
    prisma.course.findFirst(live),
    prisma.flashcard.findFirst({ where: liveCards(userId), select: { id: true } }),
    prisma.reference.findFirst(own),
  ]);
  return ["/collections", "/canvas", "/projects", "/goals", "/courses", "/cards", "/references"].filter((_, i) => found[i] === null);
}
