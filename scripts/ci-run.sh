#!/bin/sh
set -u

cd "$(git rev-parse --show-toplevel)" || exit 1

# Tests: enabled unless MEMBANK_TESTS=0 is set in .env.
if [ -f .env ] && grep -qE '^MEMBANK_TESTS=0([[:space:]]|$)' .env; then
  :
else
  bun run test || exit 1
fi

# Docker refresh: only when the CLI and the daemon are available.
if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  log="$(git rev-parse --git-dir)/membank-ci.log"
  docker compose up -d --build --force-recreate >"$log" 2>&1 || true
fi
