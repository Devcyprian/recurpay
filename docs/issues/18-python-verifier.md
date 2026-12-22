# Python webhook verifier

**Suggested complexity:** Medium

## Context

Many backends are written in Python, and a hand-written signature check is easy to get wrong.

## Current behaviour

The check exists only in the TypeScript SDK.

## What done looks like

- [ ] A `recurpay-webhooks` package with `verify_webhook(body, signature, secret, tolerance=300)`
- [ ] Same rules as the TypeScript version: raw body, old timestamps refused, constant-time comparison
- [ ] No dependencies outside the standard library, and type hints throughout
- [ ] Examples for Flask, Django and FastAPI
- [ ] Both versions are tested with the same shared test values

## Files to look at

- `packages/sdk/src/webhooks.ts`
- `packages/sdk/test/sdk.test.ts`
- `apps/web/app/docs/page.tsx`

## How to test it

Create a file of test values with `signWebhook`, and read it from both test suites. Cover a changed body, a wrong secret, an old timestamp and a malformed header.
