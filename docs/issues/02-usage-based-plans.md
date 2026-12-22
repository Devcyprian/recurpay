# Usage-based plans with a maximum per period

**Suggested complexity:** High

## Context

API products often charge for what was used. Subscribers accept that only with a firm limit.

## Current behaviour

Every payment is the plan's fixed amount.

## What done looks like

- [ ] A plan can be created as usage-based, with a maximum per period instead of a price
- [ ] The merchant reports the amount for a period, and nobody else can
- [ ] A payment is never above the maximum in the subscription, nor above its remaining budget
- [ ] A period with no report charges nothing and moves to the next date
- [ ] Checkout says that the amount varies and shows the most it can be

## Files to look at

- `contracts/recurpay/src/lib.rs` (`charge`)
- `contracts/recurpay/src/types.rs`
- `apps/api/src/keeper.ts`
- `docs/ARCHITECTURE.md` (rules)

## How to test it

Contract tests: report above the maximum, report by a stranger, two reports in one period, no report. Extend the randomised budget test.
