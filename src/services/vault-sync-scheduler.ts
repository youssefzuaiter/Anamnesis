import "server-only";
import { runVaultSyncTick, syncFolder } from "@/services/vault-sync-service";

/*
 * What keeps the folder and the notes in step while nobody presses Sync (ROADMAP item 66): a timer inside the app server, started from
 * `src/instrumentation.ts`. Every minute it follows the notes that are already paired with a file. It never creates a note or a file and
 * never writes over a conflict: new things wait for the person's own Preview and Sync. Off unless OBSIDIAN_SYNC_DIR is set, and off in
 * tests and development unless VAULT_AUTO_SYNC=1.
 */

type Handle = { stop(): void };
const shared = globalThis as unknown as { __anamnesisVaultSync?: Handle | null };

export function vaultAutoSyncEnabled(env: Record<string, string | undefined>): boolean {
  if (!syncFolder(env)) return false;
  const flag = env.VAULT_AUTO_SYNC?.trim();
  if (flag === "1") return true;
  if (flag === "0") return false;
  return env.NODE_ENV === "production";
}

export function startVaultSyncScheduler(options: { env?: Record<string, string | undefined>; intervalMs?: number; run?: () => Promise<unknown> } = {}): Handle | null {
  if (shared.__anamnesisVaultSync) return shared.__anamnesisVaultSync;
  if (!vaultAutoSyncEnabled(options.env ?? process.env)) return null;
  const run = options.run ?? runVaultSyncTick;
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await run();
    } catch (error) {
      console.error("[vault-sync] tick failed:", error instanceof Error ? error.message : "unknown error");
    } finally {
      busy = false;
    }
  }, options.intervalMs ?? 60_000);
  timer.unref();
  const handle: Handle = {
    stop() {
      clearInterval(timer);
      if (shared.__anamnesisVaultSync === handle) shared.__anamnesisVaultSync = null;
    },
  };
  shared.__anamnesisVaultSync = handle;
  return handle;
}
