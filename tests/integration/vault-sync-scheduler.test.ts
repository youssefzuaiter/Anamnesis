import "dotenv/config";
import { test } from "node:test";
import assert from "node:assert/strict";
import { vaultAutoSyncEnabled } from "@/services/vault-sync-scheduler";

test("auto sync is on only with a folder, and then on in production unless switched off", () => {
  assert.equal(vaultAutoSyncEnabled({ NODE_ENV: "production" }), false, "no folder, no sync");
  assert.equal(vaultAutoSyncEnabled({ OBSIDIAN_SYNC_DIR: "  ", NODE_ENV: "production" }), false);
  assert.equal(vaultAutoSyncEnabled({ OBSIDIAN_SYNC_DIR: "/vault", NODE_ENV: "production" }), true);
  assert.equal(vaultAutoSyncEnabled({ OBSIDIAN_SYNC_DIR: "/vault", NODE_ENV: "production", VAULT_AUTO_SYNC: "0" }), false);
  assert.equal(vaultAutoSyncEnabled({ OBSIDIAN_SYNC_DIR: "/vault", NODE_ENV: "development" }), false);
  assert.equal(vaultAutoSyncEnabled({ OBSIDIAN_SYNC_DIR: "/vault", NODE_ENV: "development", VAULT_AUTO_SYNC: "1" }), true);
});
