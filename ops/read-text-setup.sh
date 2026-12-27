#!/usr/bin/env bash
# Sets up the reading of text in photos and scans (ROADMAP item 87) on the Mac that runs the app: builds the small recogniser from
# ops/read-text.swift, keeps ops/read-text.mjs running from login on, and tells the app where it is. Nothing is downloaded, and nothing
# leaves this Mac. Safe to run again, and worth running again after a release that changes the recogniser.
#
#   ops/read-text-setup.sh [--uninstall]
set -euo pipefail
# shellcheck source=ops/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ "$(uname -s)" = Darwin ] || die "this uses macOS's own text recognition, so it needs a Mac"

LABEL="com.anamnesis.read-text"
TARGET="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"
PORT=11535

require_env_file

# The app reads its settings only when its container is made. Only a running app is touched, and only with the release it already runs.
restart_app() {
  if [ -n "${ANAMNESIS_REF:-}" ] && compose ps --status running --services 2>/dev/null | grep -qx app; then
    log "restarting the app so that it sees the change"
    compose up -d --no-deps --wait app >/dev/null
  else
    log "the app is not running; it will see the change when it starts"
  fi
}

if [ "${1:-}" = "--uninstall" ]; then
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
  rm -f "$TARGET" "$STATE_DIR/read-text"
  sed -i '' '/^READ_TEXT_URL=/d' "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  restart_app
  log "removed; photos keep the text that was already read"
  exit 0
fi

need swiftc
need node
need curl
mkdir -p "$STATE_DIR" "$(dirname "$TARGET")"

log "building the recogniser"
swiftc -O "$OPS_DIR/read-text.swift" -o "$STATE_DIR/read-text.new"
mv "$STATE_DIR/read-text.new" "$STATE_DIR/read-text"

sed -e "s#@ROOT@#$ROOT#g" -e "s#@NODE@#$(command -v node)#g" "$OPS_DIR/launchd/$LABEL.plist.template" >"$TARGET"
plutil -lint "$TARGET" >/dev/null || die "generated $TARGET is not a valid plist"
launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
# An older copy may still be stopping, and launchd refuses a second one until it has.
tries=0
until launchctl bootstrap "$DOMAIN" "$TARGET" 2>/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 10 ] || die "launchd would not start $LABEL"
  sleep 1
done

tries=0
until curl -fsS --max-time 2 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; do
  tries=$((tries + 1))
  [ "$tries" -lt 20 ] || die "the reader did not start; see $STATE_DIR/read-text.log"
  sleep 1
done
log "the reader is running"

if [ -z "$(env_value READ_TEXT_URL)" ]; then
  sed -i '' '/^READ_TEXT_URL=/d' "$ENV_FILE"
  printf 'READ_TEXT_URL=http://host.docker.internal:%s\n' "$PORT" >>"$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log "added READ_TEXT_URL to $ENV_FILE"
fi
restart_app
log "done. The first photo can take about a minute; after that each takes under a second."
