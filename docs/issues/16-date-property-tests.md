# Property tests for dates

**Suggested complexity:** Medium

## Context

Dates decide when money moves. Example tests cover the cases we thought of.

## Current behaviour

One randomised test checks that total payments never exceed the budget. Dates are covered by examples.

## What done looks like

- [ ] Randomised tests with random periods, trials, grace times and delays between calls
- [ ] Two payments are never closer than one period, unless the earlier one was late by less than a period
- [ ] The next date is always after now once a payment succeeds
- [ ] The number of payments never exceeds the number of periods that have started
- [ ] A failure prints a seed that repeats it
- [ ] The whole contract test run stays under a minute

## Files to look at

- `contracts/recurpay/src/test.rs` (`total_charged_never_exceeds_the_budget`)
- `contracts/recurpay/src/lib.rs` (`take_payment`)

## How to test it

`cargo test`. Show that the tests can fail: break the date rule on purpose, and paste the result in the pull request.
