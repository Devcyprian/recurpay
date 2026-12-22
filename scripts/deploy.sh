#!/usr/bin/env bash
# scripts/deploy.sh <testnet|local>
set -euo pipefail
cd "$(dirname "$0")/.."
network="${1:?usage: scripts/deploy.sh <testnet|local>}"

stellar contract build
pnpm --filter @recurpay/sdk build
pnpm exec tsx scripts/deploy.ts "$network"
pnpm exec tsx scripts/smoke.ts "$network"
