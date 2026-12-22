# Revenue chart by plan

**Suggested complexity:** Medium

## Context

The overview shows totals. A merchant cannot see whether revenue grows, or which plan it comes from.

## Current behaviour

The overview shows recurring revenue, the last 30 days, and counts.

## What done looks like

- [ ] The overview has a chart of net revenue per week for the last 12 weeks, split by plan
- [ ] Tokens are never added together
- [ ] The numbers come from `charges` and `refunds`, and add up to the payments page
- [ ] It works in dark mode, on a phone and by keyboard, and has a table with the same numbers
- [ ] A new merchant sees a useful empty state

## Files to look at

- `apps/api/src/server.ts` (`/v1/metrics/mrr`)
- `apps/web/app/merchant/page.tsx`
- `apps/web/app/globals.css`

## How to test it

API test with known payments and refunds across a week boundary. Include the page in the accessibility test.
