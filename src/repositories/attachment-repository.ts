import "server-only";
import { prisma } from "@/lib/prisma";
import type { AttachmentModel as Attachment } from "@/generated/prisma/models";

export async function listForNote(
  userId: string,
  noteId: string,
): Promise<Attachment[]> {
  return prisma.attachment.findMany({
    where: { userId, noteId },
    orderBy: { createdAt: "asc" },
  });
}

export async function getAttachmentRow(
  userId: string,
  attachmentId: string,
): Promise<Attachment | null> {
  return prisma.attachment.findFirst({ where: { id: attachmentId, userId } });
}

/** A photo of the caller's on a live note, or null. */
export async function getLiveFile(userId: string, attachmentId: string): Promise<Attachment | null> {
  return prisma.attachment.findFirst({ where: { id: attachmentId, userId, note: { deletedAt: null, locked: false } } });
}

/** Keeps the outcome of a reading: the words, or null for one that failed. Never over words that are there: they may be a correction. */
export async function recordReading(userId: string, attachmentId: string, readText: string | null): Promise<void> {
  await prisma.attachment.updateMany({ where: { id: attachmentId, userId, OR: [{ readText: null }, { readText: "" }] }, data: { readText, readAt: new Date() } });
}

export async function setReadText(userId: string, attachmentId: string, readText: string): Promise<void> {
  await prisma.attachment.updateMany({ where: { id: attachmentId, userId }, data: { readText, readAt: new Date() } });
}

export async function createAttachment(
  userId: string,
  input: {
    noteId: string;
    filename: string;
    mimeType: string;
    byteSize: number;
    storageKey: string;
  },
): Promise<Attachment> {
  return prisma.attachment.create({ data: { ...input, userId } });
}

export async function deleteAttachmentRow(
  userId: string,
  attachmentId: string,
): Promise<Attachment | null> {
  const row = await getAttachmentRow(userId, attachmentId);
  if (!row) return null;
  await prisma.attachment.delete({ where: { id: row.id } });
  return row;
}

/** The caller's attachment records on live notes, oldest first. No bytes: those are on disk. */
export async function listForVault(userId: string): Promise<Attachment[]> {
  return prisma.attachment.findMany({
    where: { userId, note: { deletedAt: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

/** How many attachments the caller has on live notes and how many bytes they come to. */
export async function vaultTotals(userId: string): Promise<{ count: number; bytes: number }> {
  const total = await prisma.attachment.aggregate({
    where: { userId, note: { deletedAt: null } },
    _count: { _all: true },
    _sum: { byteSize: true },
  });
  return { count: total._count._all, bytes: total._sum.byteSize ?? 0 };
}
