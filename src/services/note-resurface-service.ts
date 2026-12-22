import "server-only";
import { z } from "zod";
import { AppError } from "@/lib/api-response";
import { advanceStep, dueAfter, snoozeUntil } from "@/lib/note-resurface";
import * as repo from "@/repositories/note-resurface-repository";

const idSchema = z.uuid();
const NOT_FOUND = () => new AppError("RESOURCE_NOT_FOUND", "That note no longer exists.");
/** A foreign, trashed, missing or malformed id is one refusal, before anything is read or written. */
async function ownedLive(userId: string, raw: unknown): Promise<string> {
  const id = idSchema.safeParse(raw);
  if (!id.success || !(await repo.noteIsLive(userId, id.data))) throw NOT_FOUND();
  return id.data;
}

export async function startResurface(userId: string, noteId: unknown, now: Date = new Date()): Promise<void> {
  const id = await ownedLive(userId, noteId);
  await repo.start(userId, id, dueAfter(0, now));
}

/** "Got it": the next gap. */
export async function markSeen(userId: string, noteId: unknown, now: Date = new Date()): Promise<{ step: number; nextAt: Date }> {
  const id = await ownedLive(userId, noteId);
  const current = await repo.getOne(userId, id);
  if (!current) throw NOT_FOUND();
  const step = advanceStep(current.step);
  const nextAt = dueAfter(step, now);
  if (!(await repo.move(userId, id, step, nextAt))) throw NOT_FOUND();
  return { step, nextAt };
}

/** "Tomorrow": the same gap again, a day later. */
export async function snooze(userId: string, noteId: unknown, now: Date = new Date()): Promise<void> {
  const id = await ownedLive(userId, noteId);
  const current = await repo.getOne(userId, id);
  if (!current || !(await repo.move(userId, id, current.step, snoozeUntil(now)))) throw NOT_FOUND();
}

export async function stopResurface(userId: string, noteId: unknown): Promise<void> {
  const id = idSchema.safeParse(noteId);
  if (!id.success) throw NOT_FOUND();
  await repo.stop(userId, id.data); // scoped by userId: another account's row is not touched, and nothing says whether it existed
}

export async function resurfaceStatus(userId: string, noteId: string): Promise<{ on: boolean; step: number; nextAt: Date | null }> {
  const row = await repo.getOne(userId, noteId);
  return row ? { on: true, step: row.step, nextAt: row.nextAt } : { on: false, step: 0, nextAt: null };
}

/** For the command palette, which only has the address: refuses anything but the caller's own live note. */
export async function resurfaceState(userId: string, noteId: unknown): Promise<{ on: boolean }> {
  const id = await ownedLive(userId, noteId);
  return { on: (await repo.getOne(userId, id)) !== null };
}

export const DUE_SHOWN = 3;
export async function dueNotes(userId: string, now: Date = new Date()): Promise<{ shown: repo.DueNote[]; more: number }> {
  const [shown, total] = await Promise.all([repo.listDue(userId, now, DUE_SHOWN), repo.countDue(userId, now)]);
  return { shown, more: Math.max(0, total - shown.length) };
}
