# WooCommerce plugin

**Suggested complexity:** High

## Context

WooCommerce is widely used by small shops, which rarely have a developer.

## Current behaviour

A shop must add the button and handle webhooks itself.

## What done looks like

- [ ] A plugin that links a WooCommerce product to a RecurPay plan
- [ ] Buying opens checkout, and the order is marked paid only after a verified webhook
- [ ] Renewals, failures, cancellations and refunds update the order
- [ ] Webhook signatures and timestamps are checked in PHP, and repeats are ignored
- [ ] Setup is explained step by step, and the plugin says testnet only

## Files to look at

- `packages/sdk/src/webhooks.ts` (signature format)
- `packages/checkout/src/index.ts`
- `apps/api/src/webhooks.ts`

## How to test it

PHP tests for the signature, with values produced by `signWebhook`. Run it once in a local WordPress container, and describe how in the plugin's README.
