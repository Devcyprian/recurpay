# A one-node Stellar network whose clock can be moved forward, so tests can
# reach the next billing period without waiting for it. Only stellar-core sets
# ledger time, so only stellar-core is wrapped.
FROM stellar/quickstart:testing
RUN apt-get update && apt-get install -y --no-install-recommends faketime && rm -rf /var/lib/apt/lists/*
COPY stellar-core-wrapper.sh /usr/local/share/stellar-core-wrapper.sh
RUN ln -s "$(find /usr/lib -name libfaketime.so.1 | head -1)" /usr/local/lib/libfaketime.so.1 \
 && echo "+0" > /etc/recurpay-clock \
 && core="$(readlink -f "$(command -v stellar-core)")" \
 && mv "$core" /usr/local/share/stellar-core-real \
 && install -m 755 /usr/local/share/stellar-core-wrapper.sh "$core"
