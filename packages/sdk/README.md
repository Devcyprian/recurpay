# @recurpay/sdk

Typed client for [RecurPay](../../README.md): token subscriptions on Stellar where each one can only spend its own budget. Testnet, unaudited.

Not on npm yet. Inside this repository, build it with `pnpm --filter @recurpay/sdk build`. Needs Node 22.12+ or a browser.

```ts
import { RecurPayClient, parseAmount } from "@recurpay/sdk";
import deployment from "./deployments/testnet.json" with { type: "json" };

const recurpay = new RecurPayClient(deployment);

// Reads need no wallet.
const plan = await recurpay.getPlan(1);
const allowed = await recurpay.isActive(walletAddress, plan.id);

// Writes need a signer: any function that turns an unsigned transaction into a signed one.
const sign = async (xdr, { networkPassphrase, address }) => /* your wallet */;

const { liveUntil } = await recurpay.expiryFor(plan.periodSecs * 6);
const { value: subscriptionId, hash } = await recurpay.subscribe(
  walletAddress,
  { planId: plan.id, budget: plan.amount * 6n, liveUntil },
  sign,
);
```

| Who | Methods |
|---|---|
| Anyone | `getPlan`, `getSubscription`, `isActive`, `getAllowance`, `getHolding`, `now`, `expiryFor`, `previewCharge`, `charge`, `extendContract` |
| Subscriber | `subscribe`, `topUp`, `cancel`, `releaseUnused`, `switchPlan`, `addTrustline` |
| Merchant | `createPlan`, `setPlanActive`, `merchantCancel`, `refund` |

Amounts are `bigint` in the token's smallest unit. `parseAmount("9.99")` and `formatAmount(99900000n)` convert. Failures are `RecurPayError`s with a readable `message` and a stable `code`.

## Webhooks

```ts
import { verifyWebhook } from "@recurpay/sdk/webhooks";

const event = await verifyWebhook(rawBody, headers["recurpay-signature"], secret);
```

It throws if the signature is wrong or the message is more than 5 minutes old. Pass the raw body, not parsed JSON. The same `event.id` can arrive twice, so skip ids you have handled.
