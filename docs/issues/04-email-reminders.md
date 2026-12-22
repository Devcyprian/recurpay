# Email reminders before a payment

**Suggested complexity:** Medium

## Context

A subscriber who is reminded can add funds or cancel in time. That means fewer failed payments and fewer surprises.

## Current behaviour

Subscribers see the next payment date only if they open the portal.

## What done looks like

- [ ] A signed-in subscriber can add an email address in the portal, confirm it, and remove it
- [ ] One email goes out a set time before each payment, never two for the same payment
- [ ] It says the amount, the date and how to cancel
- [ ] Every email has a one-click unsubscribe link
- [ ] Without mail settings the feature is hidden, not broken
- [ ] Addresses never appear in merchant data

## Files to look at

- `apps/api/src/jobs.ts`
- `apps/api/src/server.ts`
- `apps/api/migrations`
- `apps/web/app/me`

## How to test it

API tests with a fake mail sender: one email per payment, none after cancelling, none before confirming.
