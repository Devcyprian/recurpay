# Read-only team members for a merchant

**Suggested complexity:** Medium

## Context

Support staff and accountants need the dashboard, but should not hold the key that receives the money.

## Current behaviour

Only the merchant's own wallet can see the merchant's data.

## What done looks like

- [ ] A merchant can add and remove team members by wallet address
- [ ] A member signs in with their own wallet and can switch to that merchant's dashboard
- [ ] Members can read and export, and every write is refused by the API, not only hidden
- [ ] Removing a member takes effect on their next request
- [ ] Webhook secrets are never shown to members

## Files to look at

- `apps/api/src/auth.ts`
- `apps/api/src/server.ts`
- `apps/web/app/merchant`

## How to test it

Extend the merchant isolation tests: a member of A cannot see B, cannot write, and loses access on removal.
