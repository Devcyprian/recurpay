# Charge many subscriptions in one transaction

**Suggested complexity:** High

## Context

The keeper sends one payment per ledger. A few thousand subscriptions due at the same hour would take hours.

## Current behaviour

`charge` takes one subscription. The keeper waits for each transaction before sending the next.

## What done looks like

- [ ] `charge_many(sub_ids)` returns one outcome per id, in order
- [ ] One failed or unknown id does not affect the others
- [ ] It has a maximum size, chosen by measuring against the network's limits, and written down
- [ ] The keeper uses batches and sends a failing batch again in smaller parts
- [ ] `charge` still works as before

## Files to look at

- `contracts/recurpay/src/lib.rs` (`charge`)
- `packages/sdk/src/client.ts`
- `apps/api/src/keeper.ts`

## How to test it

Contract test with a mix of paid, not due, failed and unknown ids. Measure the largest batch on the local network, and record the numbers in the pull request.
