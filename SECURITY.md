# Security

RecurPay runs on Stellar testnet and **has not been audited**. Do not use it with real money.

## Reporting a problem

Please do not open a public issue for anything that could take money, break the separation between budgets, or expose another merchant's data.

Use **Report a vulnerability** on the Security tab of this repository. It opens a private conversation with the maintainers. Say what you found, how to repeat it, and what someone could do with it. We will reply there, agree on a date to publish, and credit you unless you prefer otherwise.

Only the latest commit on `main` is supported.

## What the design relies on

- The contract has no admin and cannot be upgraded. A flaw cannot be patched in place: it needs a new contract, and subscribers must move to it.
- The contract never holds tokens. The worst a contract flaw could take from a wallet is that wallet's current allowance to it.
- The keeper has no special rights. Someone with its key can spend its fee money, and nothing else.
- Someone with the API's `AUTH_SECRET` could forge sign-in challenges, but would still need the merchant's signature to sign in.
- The database holds webhook secrets in plain text, because messages must be signed with them. Anyone who can read the database can forge webhooks. Protect it accordingly.
- Checkout reads the price, token and recipient from the contract, not from the API. Plan and merchant **names** come from the API and are whatever the merchant typed, so checkout shows the merchant's address too.
- The "test wallet" keeps its key in the browser's local storage. It exists only for test money.
