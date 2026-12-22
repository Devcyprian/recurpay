#!/usr/bin/env bash
# Install a released Stellar CLI on Linux x86-64: scripts/install-stellar-cli.sh 30.1.0
set -euo pipefail
version="${1:?version}"
dir="${STELLAR_CLI_DIR:-/usr/local/bin}"
name="stellar-cli-$version-x86_64-unknown-linux-gnu.tar.gz"
curl -fsSL --retry 3 "https://github.com/stellar/stellar-cli/releases/download/v$version/$name" | tar -xz -C "$dir" stellar
"$dir/stellar" --version
