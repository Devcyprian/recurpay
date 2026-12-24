# RecurPay

Recurring USDC payments on Stellar for merchants who bill monthly, where each subscription can only ever spend its own budget.

[![CI](https://github.com/recur-pay-stellar/recurpay/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/recur-pay-stellar/recurpay/actions/workflows/ci.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-1b1f3b)](LICENSE) **Testnet, unaudited. Do not use with real money.**

**Live demo:** <https://recurpay-mu.vercel.app>. No wallet needed: choose "Use a test wallet" at checkout. The demo API sleeps when idle, so signing in can take a minute the first time.  
**Contract on testnet:** [`CATSJK2RSKQLAPGSMK2SQ33TED72K6IBDNX4GXAPPH6BBFYDNPW7OSCZ`](https://stellar.expert/explorer/testnet/contract/CATSJK2RSKQLAPGSMK2SQ33TED72K6IBDNX4GXAPPH6BBFYDNPW7OSCZ)  
**A real payment,** taken after an earlier one failed and the subscriber put it right: [`44866de7…`](https://stellar.expert/explorer/testnet/tx/44866de70ce440f7b0006a11899007fb052c43bd35a5b9e48e101b372a770a4e)  
**A real hourly renewal,** taken by the keeper with nobody signing: [`18bbe665…`](https://stellar.expert/explorer/testnet/tx/18bbe665c240ce206911f46e877b8f1b6ff0fa7baec863e15620eb32dfe9c6d1)  
**Every step of a subscription's life**, with its transaction: [`deployments/testnet.json`](deployments/testnet.json)

| Token | Testnet contract |
|---|---|
| USDC | [`CBIELTK6…XQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| XLM | [`CDLZFC3S…HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

![Subscribing on testnet: choose how many payments to allow, sign once, and see what is left](docs/images/flow.gif)

## What is different

A wallet gives a contract **one** allowance per token. Subscription contracts that rely on it alone let every subscription of that wallet draw from the same pool, so one can use up the money meant for another.

- **Separate budgets.** Each subscription has its own budget on chain. A payment needs both budget and allowance.
- **One signature.** Subscribing sets the allowance, stores the budget and takes the first payment in one approval.
- **Locked price.** The merchant cannot raise the price of an existing subscription.
- **No catch-up bills.** Missed periods are never charged in a batch.
- **No admin.** The contract cannot be upgraded and never holds funds.

Setting the allowance while subscribing and letting anyone trigger a due payment are not new. [Vowena](https://github.com/vowena/protocol), for one, does both. It has an administrator and lets a merchant adjust the amount below a ceiling the subscriber accepted, which suits prices that vary. RecurPay chooses a fixed price, a separate budget and no administrator.

## Quick start

You need [Node](https://nodejs.org) 22.12 or newer, [pnpm](https://pnpm.io/installation) and Docker. This runs the whole app on your machine against the contract on testnet.

```bash
pnpm install
```

```bash
docker compose up -d --wait
```

```bash
pnpm run setup
```

```bash
pnpm dev
```

Open <http://localhost:3000>. Choose **Try the live demo**, then **Use a test wallet**: no extension needed. "Hourly dispatch" renews every hour while `pnpm dev` is running.

To deploy your own contract, install Rust and [Stellar CLI](https://github.com/stellar/stellar-cli/releases) 30.1.0 and run `scripts/deploy-testnet.sh`. To host the app, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## What you get

| Page | For |
|---|---|
| `/pay/<plan>` | Checkout. Pick how many payments to allow, see the most that can ever be taken, sign once |
| `/me` | Subscribers: next payment, budget left, history, top up, cancel, release unused allowance |
| `/merchant` | Merchants: recurring revenue, payments due, subscribers, refunds, CSV export |
| `/merchant/developers` | Signed webhooks with a delivery log and resend |
| `/docs` | Quick start for developers |

![The merchant dashboard](docs/images/dashboard.png)

## How it works

```mermaid
flowchart LR
  W[Subscriber's wallet] -- signs --> C[RecurPay contract]
  M[Merchant's wallet] -- signs --> C
  K[Keeper] -- charge --> C
  C -- transfer_from --> T[Token contract]
  C -- events --> I[Indexer]
  I --> D[(PostgreSQL)]
  D --> K
  D --> A[REST API]
  D --> H[Webhook sender] -- signed --> S[Merchant's server]
  A --> P[Web app]
  P -- reads price and state --> C
```

The contract decides everything about money. The keeper only triggers payments that are due, has no special rights, and can be run by anyone.

## Reference

| Function | Signed by | What it does |
|---|---|---|
| `create_plan`, `set_plan_active` | merchant | Create a plan, close or reopen it to new subscribers |
| `subscribe` | subscriber | Set the allowance, store the budget, take the first payment |
| `charge` | anyone | Take one payment, if it is due |
| `top_up`, `switch_plan` | subscriber | Add budget, or move to another plan of the same merchant |
| `cancel`, `release_unused` | subscriber | Cancel, and give the unused allowance back |
| `merchant_cancel`, `refund` | merchant | Cancel, or send money back |
| `get_plan`, `get_subscription`, `is_active` | nobody | Read |

Arguments, errors, events and API endpoints are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). A running API serves its OpenAPI document at `/openapi.json`.

Packages: [`@recurpay/sdk`](packages/sdk/README.md) and the embeddable button [`@recurpay/checkout`](packages/checkout/README.md). They are not on npm yet.

## Tests

```bash
cargo test
```

```bash
pnpm test
```

```bash
pnpm test:e2e
```

`cargo test` covers the contract, including a randomised test that payments never exceed a budget. `pnpm test` covers the SDK, button, API (needs `docker compose up -d`) and web helpers. `pnpm test:e2e` starts a private Stellar network with a clock that can be moved forward, deploys the real contract, and drives the app in a browser through a whole subscription: create, subscribe, renew, fail, recover, refund, cancel. It needs Docker, Rust and Stellar CLI.

## Limits

- **Testnet only, and not audited.** See [SECURITY.md](SECURITY.md).
- A budget is a limit, not a deposit. The subscriber needs the money in the wallet on the day.
- Stellar caps an allowance at about six months. Longer subscriptions must be extended by the subscriber, and the portal says when.
- If more than 20 others subscribe (or create plans) in the seconds while someone is signing, that person is asked to try again. Nothing is charged.
- The keeper takes about one payment per ledger, roughly 700 an hour.
- A free trial can be used again by cancelling and subscribing once more.
- Changing plan works in the SDK, but has no screen in the app.
- Signing in needs a classic account (`G…`). Contract wallets can subscribe through the SDK.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains the setup and what we look for. There are 18 [open starter issues](https://github.com/recur-pay-stellar/recurpay/issues?q=is%3Aissue+is%3Aopen+label%3Astarter), each with files to look at and how to test it. Choices and their reasons are in [docs/DECISIONS.md](docs/DECISIONS.md).

[MIT licence](LICENSE)
