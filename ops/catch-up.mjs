#!/usr/bin/env node
/**
 * Which scheduled jobs were missed. launchd runs a missed 03:15 job when a sleeping Mac wakes, but not when it was
 * switched off, so a Mac shut down every night never made a nightly backup. Pure, so it can be tested; ops/catch-up.sh
 * runs what this prints.
 *
 *   node ops/catch-up.mjs --dir <backup folder> --state <state folder>     # prints "backup" and/or "verify"
 */
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { newestAgeDays } from "./retention.mjs";

/** More than a day, so a Mac that is on at night makes its backup at 03:15 and not twice. */
const BACKUP_DUE_HOURS = 25;
/** This runs every five minutes, and each failed backup sends an alert. */
const RETRY_HOURS = 6;
const VERIFY_DUE_HOURS = 8 * 24;

/** `hours` is null for never. A negative age means the clock moved back: treated as due, or nothing would run until it caught up. */
const past = (hours, limit) => hours === null || hours < 0 || hours >= limit;

/**
 * @param {{ backupAgeHours: number | null, backupTriedHoursAgo: number | null, verifyTriedHoursAgo: number | null }} seen
 * @returns {("backup" | "verify")[]} in the order to run them
 */
export function dueJobs(seen) {
  const jobs = [];
  if (past(seen.backupAgeHours, BACKUP_DUE_HOURS) && past(seen.backupTriedHoursAgo, RETRY_HOURS)) jobs.push("backup");
  if (past(seen.verifyTriedHoursAgo, VERIFY_DUE_HOURS)) jobs.push("verify");
  return jobs;
}

function main() {
  const option = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];
  const now = new Date();
  const dir = option("dir");
  const age = existsSync(dir) ? newestAgeDays(readdirSync(dir).filter((name) => statSync(path.join(dir, name)).isDirectory()), now) : null;
  const tried = (job) => {
    const marker = path.join(option("state"), `catch-up-${job}`);
    return existsSync(marker) ? (now - statSync(marker).mtime) / 3_600_000 : null;
  };
  const jobs = dueJobs({ backupAgeHours: age === null ? null : age * 24, backupTriedHoursAgo: tried("backup"), verifyTriedHoursAgo: tried("verify") });
  if (jobs.length) console.log(jobs.join("\n"));
}

// The real path, because node resolves links for import.meta.url: under a linked folder this would otherwise do nothing, silently.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
