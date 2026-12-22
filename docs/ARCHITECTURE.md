# Architecture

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

The contract is the only source of truth. Everything else can be deleted and rebuilt from it, except names, webhook endpoints and sessions.

| Folder | What it is |
|---|---|
| `contracts/recurpay` | The Soroban contract |
| `packages/sdk` | Typed client: transactions, reads, event decoding, webhook checking |
| `packages/checkout` | Embeddable button, no dependencies |
| `apps/api` | REST API, indexer, keeper and webhook sender in one Node process |
| `apps/web` | Next.js app: checkout, portal, dashboard, quick start |
| `scripts` | Deploy, smoke test, local network |
| `e2e` | Browser tests against a private network |

## The contract

It has no admin, cannot be upgraded and never holds tokens. Money moves straight from subscriber to merchant.

### How separate budgets work

A token allowance belongs to a wallet and a contract, not to one subscription. If the contract trusted the allowance alone, one subscription could spend money meant for another. So each subscription stores a `budget_remaining`, and a payment needs **both** enough budget and enough allowance.

`subscribe` reads the current allowance, adds the new budget and calls the token's `approve` inside the same call. That is why one signature is enough. The allowance is kept equal to the sum of live budgets, and is lowered when the subscriber cancels.

### Rules

1. A subscription never takes more than its own budget.
2. `charge` takes at most one payment, and only when it is due. Anyone may call it.
3. A failed payment never traps. It stores `PastDue` and returns an outcome. Once the grace time has passed, the next `charge` cancels.
4. The next date is the previous due date plus one period. If a whole period or more was missed, it restarts from now. Missed time is never billed.
5. Price, period, grace and token are copied when someone subscribes. Later plan changes do not reach them.
6. Refunds come from the merchant's wallet, up to what was charged and not yet refunded.
7. A wallet has at most 50 live subscriptions, so summing its budgets has a fixed worst case.

```mermaid
stateDiagram-v2
  [*] --> Trialing: subscribe, with trial
  [*] --> Active: subscribe, first payment taken
  Trialing --> Active: charged
  Active --> Active: charged
  Trialing --> PastDue: payment failed
  Active --> PastDue: payment failed
  PastDue --> Active: charged
  PastDue --> Cancelled: grace time over
  Trialing --> Cancelled: cancel
  Active --> Cancelled: cancel
  Cancelled --> [*]
```

### Functions

| Function | Signed by | What it does |
|---|---|---|
| `create_plan(merchant, token, amount, period_secs, trial_secs, grace_secs) -> u64` | merchant | Creates a plan. Period from 1 hour to 366 days |
| `set_plan_active(plan_id, active)` | merchant | Closes or reopens it to new subscribers |
| `subscribe(subscriber, plan_id, budget, live_until) -> u64` | subscriber | Sets the allowance, stores the budget, takes the first payment unless there is a trial |
| `charge(sub_id) -> ChargeOutcome` | anyone | `Charged`, `NotDue`, `PastDue` or `Cancelled` |
| `top_up(sub_id, extra, live_until)` | subscriber | Adds budget and extends the allowance |
| `cancel(sub_id, at_period_end)` | subscriber | Cancels and releases the unused allowance |
| `merchant_cancel(sub_id)` | merchant | Cancels. Cannot touch the subscriber's allowance |
| `release_unused(subscriber, token) -> i128` | subscriber | Lowers the allowance to the sum of live budgets |
| `switch_plan(sub_id, new_plan_id, extra_budget, live_until)` | subscriber | Same merchant and token. The new price starts next period |
| `refund(sub_id, amount)` | merchant | Sends money back |
| `get_plan`, `get_subscription`, `is_active(subscriber, plan_id)` | nobody | Reads |

### Errors

Numbers are stable. New ones are added at the end.

| # | Name | Meaning |
|---|---|---|
| 1 | `PlanNotFound` | No plan has this id |
| 2 | `SubscriptionNotFound` | No subscription has this id |
| 3 | `InvalidAmount` | The amount must be above zero, or not negative where zero is allowed |
| 4 | `InvalidPeriod` | The period must be between 1 hour and 366 days |
| 5 | `InvalidDuration` | Trial and grace may each be at most 366 days |
| 6 | `PlanInactive` | The plan is closed to new subscribers |
| 7 | `BudgetTooSmall` | The budget does not cover one period |
| 8 | `InvalidExpiry` | `live_until` is not after the current ledger |
| 9 | `AlreadySubscribed` | This wallet already has a live subscription to the plan |
| 10 | `TooManySubscriptions` | This wallet already has 50 live subscriptions |
| 11 | `NotLive` | Cancelled, or cancellation is already scheduled |
| 12 | `PaymentFailed` | The first payment could not be taken, so nothing was created |
| 13 | `PlanMismatch` | The new plan has another merchant or token |
| 14 | `PaymentDue` | Settle the due payment before switching |
| 15 | `RefundTooLarge` | More than was charged and not yet refunded |
| 16 | `SelfSubscription` | A merchant cannot subscribe to their own plan |
| 17 | `Overflow` | The amounts are too large to add up |

### Events

`plan_created`, `plan_status`, `subscribed`, `charged`, `charge_failed`, `topped_up`, `cancelled`, `plan_switched`, `refunded`. The subscription (or plan) id and the merchant are topics. Each event carries enough to rebuild its record without reading the contract.

### Storage and rent

A call extends only the records it touches, to 7 days once less than 3 are left. The contract's own code is far larger, so callers never pay for it: the keeper extends it. An expired record is archived, not lost. The next transaction that needs it restores it.

## API process

`ROLE` chooses what a process runs: `all`, `api` or `worker`.

- **Indexer.** Polls `getEvents` and stores each page and the cursor in one database transaction. Repeats are ignored by event id. If the node no longer has the events we need, it rebuilds from contract reads. In that case past charges and refunds cannot be recovered one by one, only their totals.
- **Keeper.** Finds due subscriptions, simulates each charge for free, and sends only those that would change something. A failure is retried after 5 minutes, doubling to an hour. A PostgreSQL advisory lock allows one keeper at a time. Even without it, the contract refuses to charge early.
- **Webhooks.** Queued in the transaction that stores the event, so none is lost. Retried after 1, 5 and 30 minutes, then 2, 6 and 12 hours. Target addresses are resolved and checked before connecting, and private ranges are refused.
- **Sign-in.** SEP-10 style: the server issues a transaction that can never be submitted, the wallet signs it, and the API sets an HTTP-only cookie. Each challenge works once.

### Endpoints

| Path | Access |
|---|---|
| `GET /health`, `GET /ready` | public |
| `GET /v1/auth/challenge`, `POST`, `GET`, `DELETE /v1/auth/session` | sign-in |
| `GET /v1/plans`, `GET /v1/plans/:id` | public |
| `PATCH /v1/plans/:id` | merchant who owns the plan |
| `GET /v1/subscriptions`, `GET /v1/charges`, `GET /v1/charges.csv` | signed in, own data only |
| `GET /v1/metrics/mrr` | merchant |
| `GET`, `POST /v1/webhooks`, `DELETE /v1/webhooks/:id`, `POST /v1/webhooks/:id/test` | merchant |
| `GET /v1/webhooks/deliveries`, `POST /v1/webhooks/deliveries/:id/resend` | merchant |
| `GET /openapi.json` | public; the full reference |

The browser reaches these through `/api` on the web app's own origin, so the session cookie is first-party.
