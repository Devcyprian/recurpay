# French and Portuguese translations

**Suggested complexity:** Medium

## Context

Many people who could use this do not read English comfortably, and nobody should sign a payment they cannot read.

## Current behaviour

All text is English and written inside the components. Dates always use the `en-GB` format.

## What done looks like

- [ ] Checkout and portal are available in English, French and Portuguese
- [ ] The language follows the browser, can be changed, and is remembered
- [ ] Dates, numbers and plurals follow the language
- [ ] The page's `lang` attribute is right
- [ ] A missing translation fails a test, not the page
- [ ] A fluent speaker has checked each language

## Files to look at

- `apps/web/lib/format.ts`
- `apps/web/app/pay/[planId]`
- `apps/web/app/me`
- `packages/sdk/src/errors.ts`

## How to test it

A test that each language has the same keys. Run the phone-width browser tests in French, whose text is longer.
