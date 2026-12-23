#!/usr/bin/env bash
# Makes the backup, and runs the weekly backup check, that were missed because this machine was switched off.
#
#   ops/catch-up.sh
#
# Called by ops/update.sh every five minutes. It never fails its caller: a problem is logged here, and the job
# itself alerts the phone. Which jobs are due is decided in ops/catch-up.mjs.
set -euo pipefail
# shellcheck source=ops/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

command -v node >/dev/null 2>&1 || exit 0
# Just after a start Docker may not be up yet. Nothing is recorded, so the next run tries again.
compose ps --status running --services 2>/dev/null | grep -qx postgres || exit 0

mkdir -p "$STATE_DIR"
for job in $(node "$OPS_DIR/catch-up.mjs" --dir "$BACKUP_DIR" --state "$STATE_DIR"); do
  touch "$STATE_DIR/catch-up-$job"
  case "$job" in
    backup)
      log "the nightly backup was missed; making one now"
      if ! "$OPS_DIR/backup.sh" >>"$STATE_DIR/backup.log" 2>&1; then
        log "the backup did not complete; see $STATE_DIR/backup.log"
        exit 0
      fi ;;
    verify)
      log "the weekly backup check was missed; running it now"
      "$OPS_DIR/verify-backup.sh" >>"$STATE_DIR/verify.log" 2>&1 || log "the backup check failed; see $STATE_DIR/verify.log" ;;
  esac
done
