"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, toApiResponse } from "@/lib/api-response";
import * as service from "@/services/note-resurface-service";

/** The account comes from the session; the browser sends a note id, and the service checks it is the caller's. */
async function run(call: (userId: string) => Promise<unknown>): Promise<ApiResponse<null>> {
  try {
    await call(await requireUserId());
    revalidatePath("/");
    revalidatePath("/notes/[id]", "page");
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function resurfaceStateAction(noteId: unknown): Promise<ApiResponse<{ on: boolean }>> {
  try {
    return ok(await service.resurfaceState(await requireUserId(), noteId));
  } catch (error) {
    return toApiResponse(error);
  }
}
export async function startResurfaceAction(noteId: unknown): Promise<ApiResponse<null>> {
  return run((userId) => service.startResurface(userId, noteId));
}
export async function markSeenAction(noteId: unknown): Promise<ApiResponse<null>> {
  return run((userId) => service.markSeen(userId, noteId));
}
export async function snoozeResurfaceAction(noteId: unknown): Promise<ApiResponse<null>> {
  return run((userId) => service.snooze(userId, noteId));
}
export async function stopResurfaceAction(noteId: unknown): Promise<ApiResponse<null>> {
  return run((userId) => service.stopResurface(userId, noteId));
}
