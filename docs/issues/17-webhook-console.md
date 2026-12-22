# Webhook test console

**Suggested complexity:** Medium

## Context

A developer building a handler needs to see each event type without waiting for a real failure or refund.

## Current behaviour

The dashboard can send a `ping`, shows a delivery log, and can resend.

## What done looks like

- [ ] A merchant can choose any event type and send an example to their endpoint
- [ ] Examples have the same shape as real events and are clearly marked as tests
- [ ] The page shows the headers and body sent, the status, the time it took, and the start of the answer
- [ ] The example can be copied as a `curl` command
- [ ] The answer is shown as plain text, and private addresses are still refused

## Files to look at

- `apps/api/src/webhooks.ts`
- `apps/api/src/server.ts` (`/v1/webhooks/:id/test`)
- `apps/web/app/merchant/developers/page.tsx`

## How to test it

API test that each example has the same fields as the real event. Browser test against a small local server, as in `e2e/lifecycle.spec.ts`.
