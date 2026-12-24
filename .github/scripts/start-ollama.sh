#!/usr/bin/env bash
# Installs Ollama, starts it and pulls the two models the app uses (OLLAMA_EMBEDDING_MODEL, OLLAMA_CHAT_MODEL).
# Every download is tried up to 4 times: a 503 from the model registry failed a whole run of main on 2026-11-23.
set -euo pipefail

retry() {
  local attempt
  for attempt in 1 2 3 4; do
    if "$@"; then return 0; fi
    if [ "$attempt" -lt 4 ]; then
      echo "attempt $attempt failed: $*" >&2
      sleep "$((attempt * ${RETRY_SECONDS:-10}))"
    fi
  done
  echo "::error::gave up after 4 attempts: $*" >&2
  return 1
}

installer="$(mktemp)"
retry curl -fsSL https://ollama.com/install.sh -o "$installer"
retry sh "$installer"

# The install script may start a service of its own; a second server then stops at once, which is fine.
nohup ollama serve > /tmp/ollama.log 2>&1 &

answers() { curl -sf http://localhost:11434/api/version > /dev/null; }
for _ in $(seq 1 30); do
  if answers; then break; fi
  sleep 2
done
answers || { echo "::error::Ollama did not start"; tail -20 /tmp/ollama.log; exit 1; }

retry ollama pull "$OLLAMA_EMBEDDING_MODEL"
retry ollama pull "$OLLAMA_CHAT_MODEL"
