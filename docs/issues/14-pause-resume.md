# Pause and resume a subscription

**Suggested complexity:** High

## Context

Someone who is away for a month should not have to cancel and start again at a new price.

## Current behaviour

A subscriber can only cancel. Coming back means the plan's current price.

## What done looks like

- [ ] The subscriber can pause, and nothing is charged until they resume
- [ ] Resuming keeps the locked price and the budget
- [ ] Time already paid for is not lost: the days left when pausing are still there after resuming
- [ ] Pausing is refused while a payment is due
- [ ] `is_active` is false while paused, once the paid period is over
- [ ] New events, webhooks, and a clear state in portal and dashboard

## Files to look at

- `contracts/recurpay/src/lib.rs`
- `contracts/recurpay/src/types.rs` (`Status`)
- `packages/sdk/src/events.ts`
- `apps/api/src/indexer.ts`
- `apps/web/app/me`

## How to test it

Contract tests at the exact boundary times. Extend the randomised test with pauses. Browser test that pauses, moves the clock past a due date, and resumes.
