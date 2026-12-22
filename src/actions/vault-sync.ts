"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/session";
import { type ApiResponse, ok, toApiResponse } from "@/lib/api-response";
import type { SyncReport } from "@/lib/vault-sync";
import * as service from "@/services/vault-sync-service";

/** The account comes from the session and the folder from the server's environment: the browser sends nothing but which of the three it wants. */

export async function previewVaultSyncAction(): Promise<ApiResponse<SyncReport>> {
  try {
    return ok(await service.runVaultSync(await requireUserId(), { apply: false }));
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function runVaultSyncAction(): Promise<ApiResponse<SyncReport>> {
  try {
    const report = await service.runVaultSync(await requireUserId(), { apply: true });
    revalidatePath("/notes");
    revalidatePath("/settings");
    return ok(report);
  } catch (error) {
    return toApiResponse(error);
  }
}

export async function stopVaultSyncAction(): Promise<ApiResponse<{ forgotten: number }>> {
  try {
    const forgotten = await service.stopVaultSync(await requireUserId());
    revalidatePath("/settings");
    return ok({ forgotten });
  } catch (error) {
    return toApiResponse(error);
  }
}
