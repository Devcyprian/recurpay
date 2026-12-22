#!/usr/bin/env bash
# Build, deploy to Stellar testnet, write deployments/testnet.json, seed the demo
# plans and run the smoke test. Safe to repeat, for example after a testnet reset.
exec "$(dirname "$0")/deploy.sh" testnet
