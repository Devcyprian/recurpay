#!/bin/sh
export LD_PRELOAD=/usr/local/lib/libfaketime.so.1
export FAKETIME_TIMESTAMP_FILE=/etc/recurpay-clock
export FAKETIME_NO_CACHE=1
export FAKETIME_DONT_FAKE_MONOTONIC=1
export DONT_FAKE_MONOTONIC=1
exec /usr/local/share/stellar-core-real "$@"
