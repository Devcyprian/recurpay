#!/usr/bin/env bash
# Run a private Stellar network in Docker.
#   scripts/localnet.sh up             start it and wait until it is healthy
#   scripts/localnet.sh advance 3600   move the ledger clock forward, in seconds
#   scripts/localnet.sh down           stop it and delete its data
set -euo pipefail
cd "$(dirname "$0")/.."

NAME=recurpay-localnet
IMAGE=recurpay-localnet
PORT="${LOCALNET_PORT:-8000}"
RPC="http://localhost:$PORT/rpc"

ledger_time() {
  curl -sf -m 5 "$RPC" -H 'content-type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' |
    sed -n 's/.*"status":"healthy".*"latestLedgerCloseTime":"\([0-9]*\)".*/\1/p'
}

wait_for() { # wait_for <minimum ledger time>
  for _ in $(seq 45); do
    now="$(ledger_time || true)"
    if [ -n "$now" ] && [ "$now" -ge "$1" ]; then return 0; fi
    sleep 1
  done
  echo "The local network did not get there in time. Last log lines:" >&2
  docker logs --tail 30 "$NAME" >&2
  exit 1
}

case "${1:-}" in
  up)
    # Proxy settings are passed on only when the host has them.
    docker build -q -t "$IMAGE" --network host \
      --build-arg HTTP_PROXY --build-arg HTTPS_PROXY --build-arg http_proxy --build-arg https_proxy \
      docker/localnet >/dev/null
    docker rm -f "$NAME" >/dev/null 2>&1 || :
    docker run -d --name "$NAME" -p "$PORT:8000" "$IMAGE" --local --limits testnet --enable rpc,horizon >/dev/null
    wait_for 1
    for _ in $(seq 60); do
      code="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://localhost:$PORT/friendbot" || :)"
      if [ "$code" = 400 ]; then echo "Local network ready at $RPC"; exit 0; fi
      sleep 1
    done
    echo "Friendbot did not start" >&2; exit 1
    ;;
  advance)
    seconds="${2:?seconds to advance}"
    before="$(ledger_time)"
    offset="$(docker exec "$NAME" cat /etc/recurpay-clock)"
    docker exec "$NAME" sh -c "echo '+$((${offset#+} + seconds))' > /etc/recurpay-clock"
    wait_for "$((before + seconds))"
    echo "Ledger clock moved forward ${seconds}s"
    ;;
  down)
    docker rm -f "$NAME" >/dev/null
    ;;
  *)
    sed -n '2,6p' "$0"; exit 1 ;;
esac
