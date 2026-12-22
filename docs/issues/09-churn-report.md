# Churn and retention report

**Suggested complexity:** Medium

## Context

Recurring revenue alone hides subscribers who leave.

## Current behaviour

Cancelled subscriptions are listed with a reason, but nothing is worked out from them.

## What done looks like

- [ ] A report shows, per month, how many subscribers started, stayed and left
- [ ] Leaving is split into cancelled by subscriber, cancelled by merchant, and payment failed
- [ ] A trial that ended without a payment is counted separately
- [ ] The page explains how each figure is worked out
- [ ] The report can be exported as CSV

## Files to look at

- `apps/api/src/server.ts`
- `apps/api/migrations/001_init.sql` (`cancel_reason`, `cancelled_at`)
- `apps/web/app/merchant`

## How to test it

API tests with a fixed set of subscriptions and hand-checked results, including one who leaves and comes back.
