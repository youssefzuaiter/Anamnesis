"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, toApiResponse } from "@/lib/api-response";
import * as service from "@/services/note-property-service";

/** The account always comes from the session. The browser sends a note id, a property's name or id and a value; every one is checked again in the service. */
function refresh() {
  revalidatePath("/notes/[id]", "page");
  revalidatePath("/collections/[id]", "page");
}

export async function addPropertyAction(raw: unknown): Promise<ApiResponse<null>> {
  try {
    const userId = await requireUserId();
    await service.createDefinition(userId, raw);
    refresh();
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function addPropertyOptionAction(definitionId: unknown, option: unknown): Promise<ApiResponse<null>> {
  try {
    const userId = await requireUserId();
    await service.addOption(userId, typeof definitionId === "string" ? definitionId : "", option);
    refresh();
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function removePropertyAction(definitionId: unknown): Promise<ApiResponse<null>> {
  try {
    const userId = await requireUserId();
    await service.deleteDefinition(userId, typeof definitionId === "string" ? definitionId : "");
    refresh();
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function setNotePropertyAction(noteId: unknown, name: unknown, value: unknown): Promise<ApiResponse<null>> {
  try {
    const userId = await requireUserId();
    await service.setNoteProperty(userId, noteId, name, value);
    refresh();
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}
