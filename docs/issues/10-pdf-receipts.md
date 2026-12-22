# PDF receipts

**Suggested complexity:** Medium

## Context

Businesses need a document for their accounts.

## Current behaviour

Payments are listed in the portal and in a CSV, with links to the explorer.

## What done looks like

- [ ] Subscriber and merchant can download a PDF for each successful payment
- [ ] It shows both parties, plan, amount, token, date and transaction hash, and any refund
- [ ] It says that it is a receipt and not a tax invoice, and shows the network
- [ ] Nobody else can download it
- [ ] Names with accents and non-Latin letters are shown correctly

## Files to look at

- `apps/api/src/server.ts` (`/v1/charges`)
- `apps/web/app/me`
- `apps/web/app/merchant/payments`

## How to test it

API tests for access by subscriber, merchant and a stranger. Read the text back from a generated file and compare it.
