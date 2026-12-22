# Annual and monthly plan pairs with a savings label

**Suggested complexity:** Medium

## Context

Most products offer both and show what the annual plan saves. Now a merchant must share two separate links.

## Current behaviour

Each plan has its own checkout page, with no link between plans.

## What done looks like

- [ ] A merchant can link two of their own plans that use the same token
- [ ] Either checkout link shows a switch between the two
- [ ] The saving is worked out from the two on-chain prices, not typed in, and is hidden when there is none
- [ ] Linking a plan that belongs to someone else is refused

## Files to look at

- `apps/api/migrations`
- `apps/api/src/server.ts` (`/v1/plans/:id`)
- `apps/web/app/pay/[planId]`
- `apps/web/lib/format.ts`

## How to test it

Unit-test the saving, including rounding and no saving. API test that merchants cannot link other merchants' plans. Browser test for the switch at phone width.
