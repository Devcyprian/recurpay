# Prometheus metrics for the keeper

**Suggested complexity:** Medium

## Context

If the keeper stops or runs out of XLM, merchants quietly stop being paid.

## Current behaviour

The keeper writes logs. `/ready` reports whether the indexer is keeping up.

## What done looks like

- [ ] `/metrics` in the Prometheus format, off unless a token is set, and refused without it
- [ ] Payments by outcome, transactions sent and failed, and time per pass
- [ ] How many subscriptions are overdue, and by how long at most
- [ ] The keeper's XLM balance, and how far the indexer is behind
- [ ] An example alert for each in the docs

## Files to look at

- `apps/api/src/keeper.ts`
- `apps/api/src/jobs.ts`
- `apps/api/src/server.ts`
- `docs/DEPLOYMENT.md`

## How to test it

API test that runs one keeper pass and reads the counters, and one for access without the token.
