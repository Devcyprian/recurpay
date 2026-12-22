# Vue version of the subscribe button

**Suggested complexity:** Medium

## Context

The button is a custom element, which works in Vue but has no types, props or events there.

## Current behaviour

`@recurpay/checkout` offers `openCheckout`, `defineButton` and a script file.

## What done looks like

- [ ] A `@recurpay/checkout-vue` package with a `RecurPayButton` component for Vue 3
- [ ] Typed `base` and `plan-id` props, a default slot, and `subscribed` and `error` events
- [ ] It uses `openCheckout` and does not copy its logic
- [ ] It renders on a server without touching `window`
- [ ] Its README has an example that works

## Files to look at

- `packages/checkout/src/index.ts`
- `packages/checkout/test/checkout.test.ts`
- `pnpm-workspace.yaml`

## How to test it

Component tests for success, a closed window and a blocked window. Render it once with Vue's server renderer.
