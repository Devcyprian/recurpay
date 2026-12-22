# Decisions

Choices the specification left open, and why. Newest last.

## Contract

1. **Late payments.** If one full period or more has passed since the due date, the next date is now plus one period. Otherwise it is the old due date plus one period, so dates do not drift.
2. **Zero grace cancels at once.** With no grace time, the first failed payment cancels.
3. **No last attempt after grace.** Once the grace time is over, `charge` cancels without trying again. The subscriber may no longer expect the payment.
4. **One live subscription per plan and wallet.** Otherwise a double click could subscribe twice.
5. **A merchant cannot subscribe to their own plan.** It would inflate their figures at no cost.
6. **`top_up` with zero extra** only extends the allowance. If the allowance has lapsed or was revoked, it is restored to the sum of live budgets, because the subscriber is signing exactly for that.
7. **Cancelling releases the allowance at once**, also when it takes effect at the period's end. Nothing more will be charged.
8. **`switch_plan` is refused while a payment is due**, so nobody can skip a payment by switching. It is available in the SDK. The web app has no screen for it.
9. **`is_active` goes by date and includes grace time.** It is right even if no keeper has run.
10. **Cancelled budgets are set to zero**, so a sum over subscriptions never counts them.
11. **A trial can be used again** by cancelling and resubscribing. The contract does not remember past subscribers, because that would grow without limit and a new wallet costs nothing anyway.
12. **Callers do not pay the contract's rent.** The first version extended everything to 120 days on each call, as is common. On testnet that failed: the network was over its storage target, rent had risen steeply, and one call was quoted at about 5,169 XLM, more than a transaction may pay. Calls now extend only their own small records, to 7 days, and the keeper extends the code.

## SDK

13. **Spare id slots.** Ids are sequential, so two people subscribing at the same moment get different ids than they simulated, and a transaction may only touch storage it declared. The SDK declares 20 extra slots, for about 0.02 XLM. If more than 20 others get in between preparing and sending, the transaction fails without taking a payment and the user is asked to try again.
14. **One transaction at a time per account.** Two at once would use the same sequence number.
15. **Dates come from the ledger**, never from the device's clock.
16. **Allowance expiry has a 10% margin**, because ledgers do not take exactly five seconds.

## API

17. **Extra tables.** `events` makes replays harmless, `plan_details` holds names, and `migrations` tracks the schema. Names are off chain: they are not needed to move money and may need correcting.
18. **Demo names come from the deployment file**, so the demo plan explains itself even while the API is asleep.
19. **Sign-in is for classic accounts (`G…`).** Contract wallets can subscribe through the SDK but cannot sign in to the dashboard.
20. **Cookies through a same-origin proxy.** The web app forwards `/api` to the API. This avoids third-party cookies and tokens in local storage.
21. **The keeper sends one charge at a time**, about one per ledger. That is roughly 700 an hour, and is simple to reason about.
22. **Webhook secrets are stored in plain text.** They are needed to sign. See `SECURITY.md`.
23. **Monthly recurring revenue** counts active subscriptions that are not set to end, scaled to an average month (30.4 days), per token. Trials and past-due subscriptions are left out until they pay.

## Web

24. **Price, token and recipient are read from the contract** by the browser. A wrong or hostile API cannot change what is signed.
25. **A built-in test wallet.** Someone with no wallet can try the whole flow on testnet. Its key stays in that browser and holds only test money.
26. **Checkout cannot be put in a frame**, since it asks for a signature. The button opens a window instead.

## Tools

27. **TypeScript 6.0.3 and ESLint 9**, because `typescript-eslint` 8 does not support TypeScript 7.
28. **A private network with a movable clock** for end-to-end tests. Only `stellar-core` runs under `libfaketime`, so the shortest allowed period (1 hour) can be tested in seconds against the real contract.
29. **Prior art.** The specification names billcycle, lumensub and SorobanPay. We searched for them and could not find their repositories, so we make no claims about them. We read the README of [Vowena](https://github.com/vowena/protocol), which also sets the allowance while subscribing. No code or idea was taken from it.
