/** Backups that a machine switched off at night would otherwise never make (ops/catch-up.mjs, ops/catch-up.sh). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { dueJobs } from "../../ops/catch-up.mjs";

const fresh = { backupAgeHours: 2, backupTriedHoursAgo: null, verifyTriedHoursAgo: 24 };

test("nothing is due while the nightly jobs are running as planned", () => {
  assert.deepEqual(dueJobs(fresh), []);
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: 24.9 }), [], "the nightly run has its chance first");
});

test("a backup is due once the newest is over 25 hours old, or there is none", () => {
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: 25 }), ["backup"]);
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: 16 * 24 }), ["backup"]);
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: null }), ["backup"]);
});

test("a failing backup is tried again after six hours, not every five minutes", () => {
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: 40, backupTriedHoursAgo: 0.1 }), []);
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: 40, backupTriedHoursAgo: 6 }), ["backup"]);
});

test("the weekly check is due after eight days, or if it never ran, and comes after the backup", () => {
  assert.deepEqual(dueJobs({ ...fresh, verifyTriedHoursAgo: 7.9 * 24 }), []);
  assert.deepEqual(dueJobs({ ...fresh, verifyTriedHoursAgo: 8 * 24 }), ["verify"]);
  assert.deepEqual(dueJobs({ backupAgeHours: 400, backupTriedHoursAgo: null, verifyTriedHoursAgo: null }), ["backup", "verify"]);
});

test("a clock that went backwards (a backup from the future) does not stop backups for good", () => {
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: -30 }), ["backup"]);
  assert.deepEqual(dueJobs({ ...fresh, backupAgeHours: 40, backupTriedHoursAgo: -5 }), ["backup"]);
});

/** The real catch-up.sh in a throwaway copy, with docker and the two jobs replaced by stand-ins that record being called. */
function sandbox({ postgres = "postgres", backupExit = 0 } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "catch-up-"));
  const ops = path.join(root, "ops");
  mkdirSync(path.join(root, "bin"));
  mkdirSync(path.join(root, "backups"));
  mkdirSync(ops);
  for (const file of ["lib.sh", "catch-up.sh", "catch-up.mjs", "retention.mjs"]) cpSync(path.join("ops", file), path.join(ops, file));
  const script = (file: string, body: string) => {
    writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(file, 0o755);
  };
  script(path.join(root, "bin", "docker"), `echo "${postgres}"`);
  script(path.join(ops, "backup.sh"), `echo backup >>"${root}/calls"; exit ${backupExit}`);
  script(path.join(ops, "verify-backup.sh"), `echo verify >>"${root}/calls"`);
  writeFileSync(path.join(root, ".env.production"), "");
  const env = { ...process.env, PATH: `${root}/bin:${process.env.PATH}`, ANAMNESIS_BACKUP_DIR: path.join(root, "backups") };
  for (const name of ["ANAMNESIS_STATE_DIR", "ANAMNESIS_ENV_FILE", "ANAMNESIS_COMPOSE_FILE", "COMPOSE_PROJECT_NAME"]) delete (env as Record<string, string | undefined>)[name];
  return {
    root,
    run: () => spawnSync("bash", [path.join(ops, "catch-up.sh")], { env, encoding: "utf8" }),
    calls: () => (existsSync(`${root}/calls`) ? readFileSync(`${root}/calls`, "utf8").trim().split("\n") : []),
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
const stamp = (date: Date) => `anamnesis-${date.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;

test("the script makes an overdue backup, then checks it, and a second run does neither", () => {
  const box = sandbox();
  try {
    mkdirSync(path.join(box.root, "backups", stamp(new Date(Date.now() - 16 * 86_400_000))));
    assert.equal(box.run().status, 0);
    assert.deepEqual(box.calls(), ["backup", "verify"]);
    box.run();
    assert.deepEqual(box.calls(), ["backup", "verify"]);
  } finally {
    box.remove();
  }
});

test("a fresh backup is left alone, and the weekly check runs again when its record is old", () => {
  const box = sandbox();
  try {
    mkdirSync(path.join(box.root, "backups", stamp(new Date())));
    mkdirSync(path.join(box.root, "ops", "state"));
    const marker = path.join(box.root, "ops", "state", "catch-up-verify");
    writeFileSync(marker, "");
    box.run();
    assert.deepEqual(box.calls(), []);
    const old = new Date(Date.now() - 9 * 86_400_000);
    utimesSync(marker, old, old);
    box.run();
    assert.deepEqual(box.calls(), ["verify"]);
  } finally {
    box.remove();
  }
});

test("with the database not running it does nothing, records nothing and does not fail", () => {
  const box = sandbox({ postgres: "" });
  try {
    assert.equal(box.run().status, 0);
    assert.deepEqual(box.calls(), []);
    assert.equal(existsSync(path.join(box.root, "ops", "state", "catch-up-backup")), false, "so it is tried as soon as the database is up");
  } finally {
    box.remove();
  }
});

test("a failed backup is reported, does not stop the caller, and is not checked", () => {
  const box = sandbox({ backupExit: 1 });
  try {
    const result = box.run();
    assert.equal(result.status, 0);
    assert.match(result.stderr, /backup did not complete/);
    assert.deepEqual(box.calls(), ["backup"]);
  } finally {
    box.remove();
  }
});

test("the updater runs the catch-up before it looks at the registry, so being offline does not skip it", () => {
  const source = readFileSync("ops/update.sh", "utf8");
  assert.ok(source.indexOf("catch-up.sh") > source.indexOf("lock_held_by_other"));
  assert.ok(source.indexOf("catch-up.sh") < source.indexOf("imagetools inspect"));
});
