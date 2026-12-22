#!/usr/bin/env bash
# End-to-end tests against a private Stellar network with a movable clock.
# Needs Docker and PostgreSQL (docker compose up -d). Arguments go to Playwright.
#   REUSE_LOCALNET=1   keep a running network and its deployment, and skip the build
set -euo pipefail
cd "$(dirname "$0")/.."

export RECURPAY_NETWORK=local
export DATABASE_URL="${E2E_DATABASE_URL:-postgres://recurpay:recurpay@localhost:5432/recurpay}"
export WEB_ORIGIN=http://localhost:3000 API_URL=http://localhost:4000 WEBHOOK_ALLOW_PRIVATE=1 ROLE=all

if [ -z "${REUSE_LOCALNET:-}" ]; then
  scripts/localnet.sh up
  scripts/deploy.sh local
  pnpm build
fi
pnpm exec playwright test "$@"
