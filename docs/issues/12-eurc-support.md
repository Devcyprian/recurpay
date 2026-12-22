# EURC in checkout

**Suggested complexity:** Medium

## Context

European merchants want to price in euros.

## Current behaviour

The app offers the tokens listed in the deployment file: USDC and XLM.

## What done looks like

- [ ] EURC on testnet is in the token list, with its issuer checked against Circle's documentation and linked in the pull request
- [ ] A merchant can create a EURC plan and a subscriber can pay for it
- [ ] Checkout offers to add EURC when the wallet cannot hold it, and says where to get test EURC
- [ ] Totals in different tokens are never added together

## Files to look at

- `scripts/deploy.ts` (`tokens`)
- `deployments/testnet.json`
- `apps/web/lib/config.ts` (`USDC_FAUCET`)
- `apps/web/app/pay/[planId]`

## How to test it

Add EURC to the local network in `scripts/deploy.ts` and run the lifecycle browser test with it. Complete one subscription on testnet and link the transaction.
