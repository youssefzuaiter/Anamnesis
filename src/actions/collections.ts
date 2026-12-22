"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, toApiResponse } from "@/lib/api-response";
import * as service from "@/services/collection-service";

/** The account always comes from the session. The browser sends a collection id and the form's fields; the service checks every one again. */
function refresh() {
  revalidatePath("/collections");
  revalidatePath("/collections/[id]", "page");
}

export async function createCollectionAction(raw: unknown): Promise<ApiResponse<{ id: string }>> {
  try {
    const userId = await requireUserId();
    const created = await service.createCollection(userId, raw);
    refresh();
    return ok(created);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function updateCollectionAction(id: unknown, raw: unknown): Promise<ApiResponse<null>> {
  try {
    const userId = await requireUserId();
    await service.updateCollection(userId, id, raw);
    refresh();
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function deleteCollectionAction(id: unknown): Promise<ApiResponse<null>> {
  try {
    const userId = await requireUserId();
    await service.deleteCollection(userId, id);
    refresh();
    return ok(null);
  } catch (error) {
    return toApiResponse(error);
  }
}
