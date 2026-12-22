# Coupon codes with a limited number of discounted periods

**Suggested complexity:** High

## Context

Merchants use introductory offers such as "50% off for three months" to win their first subscribers. Today the only offer they can make is a free trial.

## Current behaviour

A plan has one price. The contract copies it into the subscription, and every payment takes that amount.

## What done looks like

- [ ] A merchant can create a coupon for a plan: discount, number of periods, maximum uses and an optional end date
- [ ] `subscribe` accepts a coupon, and the subscription stores its discounted price and how many discounted periods are left
- [ ] A coupon that is used up, expired or for another plan is refused with its own error number
- [ ] Checkout accepts a code and shows both the discounted and the later price before signing, and the maximum total is right
- [ ] The price-lock rule still holds: a coupon cannot change after someone has used it

## Files to look at

- `contracts/recurpay/src/lib.rs` (`subscribe`, `take_payment`)
- `contracts/recurpay/src/types.rs`
- `packages/sdk/src/client.ts`
- `apps/web/app/pay/[planId]`

## How to test it

Add contract tests for each refusal and for the change from discounted to full price. Extend the randomised budget test with coupons. Add a browser test that subscribes with a code and moves the clock past the last discounted period.
