# Deployment

Everything here is for **testnet**. RecurPay is unaudited.

## 1. The contract

```bash
scripts/deploy-testnet.sh
```

This one command builds the contract, creates and funds any missing keys in `.env`, deploys, creates the demo merchant and its two plans, writes `deployments/testnet.json`, and runs the smoke test. The smoke test takes one subscription through its whole life and saves each transaction hash.

Commit `deployments/testnet.json`. The API and the web app read it when they are built. Testnet is reset from time to time, which deletes every contract. Run the command again, commit, and redeploy both. The API notices the new contract and starts its index afresh. Webhook endpoints are kept.

`.env` now holds the keeper's key and the demo merchant's key. Keep it: without the merchant's key you cannot manage the demo plans.

## 2. The API, indexer and keeper

One always-on Node process and a PostgreSQL database (17 is what we test with). The image runs anywhere that runs containers:

```bash
docker build -f apps/api/Dockerfile -t recurpay-api .
```

| Variable | Value |
|---|---|
| `RECURPAY_NETWORK` | `testnet` |
| `DATABASE_URL` | From your database host. Add `?sslmode=require` if it asks for TLS |
| `WEB_ORIGIN` | The web app's public address. Sign-in fails if it is wrong |
| `KEEPER_SECRET` | From `.env`. Set it as a secret |
| `AUTH_SECRET` | From `.env`. Set it as a secret |
| `TRUST_PROXY` | `1` if the host puts a proxy in front, as most do |
| `PORT` | Usually set by the host. Default 4000 |

Migrations run on start. Point the health check at `/health`. `/ready` also checks that the database answers and the indexer is keeping up.

Never set `WEBHOOK_ALLOW_PRIVATE` on a public server. It is refused outside the local network.

### On Render

[`render.yaml`](../render.yaml) describes the service and its database.

1. Deploy the web app first (step 3 below), so you know its address.
2. In Render choose **New > Blueprint** and pick this repository.
3. It asks for three values: `WEB_ORIGIN`, the web app's address with `https://` and no slash at the end, and `KEEPER_SECRET` and `AUTH_SECRET` from `.env`.
4. When it is live, copy the service's address, set it as `API_URL` in Vercel, and redeploy the web app.

The file uses Render's free plans, so nothing is charged. They have two limits:

- **The service sleeps after 15 minutes without visitors** and takes about a minute to wake. No payments are taken while it sleeps. Due payments are taken when it wakes, and a plan that missed a whole period restarts from then.
- **The database expires after 30 days.** Plans and subscriptions can be read back from the contract. Webhook endpoints, plan names and older payment history cannot.

For the first, `.github/workflows/wake.yml` wakes our demo once an hour, so due payments are taken up to about an hour late. GitHub switches such schedules off after 60 days without a commit. Change the address in it if you host your own.

To avoid both, change the two `plan` lines as their comments say. On 24 December 2026 Render listed those plans at $7 and $6 a month, plus $0.30 per GB of database storage.

### If the host sleeps

A sleeping process charges nobody. Set `ROLE=api` on the web service, and run the background work as a scheduled job every few minutes with the same variables:

```bash
node dist/once.js
```

It indexes, charges everything due, sends webhooks, and exits. Payments are then taken up to one interval late. That does no harm: due dates do not move.

### Keeper funds

The keeper needs only XLM for fees, and has no rights over anyone's money. It also pays the rent for the contract's code. **This is the larger cost on testnet:** when testnet is above its storage target, as it was on 22 December 2026, rent runs to about 40 XLM a day. Check its balance now and then. Friendbot gives 10,000 test XLM to a new account. If the keeper runs dry, the contract keeps working for everyone else, and charging resumes when it is funded.

## 3. The web app

On Vercel:

1. Import the repository and set **Root Directory** to `apps/web`. Keep "Include files outside the root directory" on.
2. Leave the build command alone. `apps/web/vercel.json` sets it, because the SDK and the button must be built first.
3. Set `RECURPAY_NETWORK=testnet` and `API_URL` to the API's public address.

Both are read **at build time**. Changing either needs a new deployment. No secret belongs here.

Then set the API's `WEB_ORIGIN` to the address Vercel gives you.

## 4. Check it

- Open the site in a private window with no wallet. The demo plan should be on the home page.
- Subscribe to "Hourly dispatch" with the test wallet, and look at `/me` an hour later. It should show a second payment.
- `https://<api>/ready` should answer 200.

## 5. Packages

`@recurpay/sdk` and `@recurpay/checkout` are ready to publish and are not on npm yet:

```bash
pnpm --filter "./packages/*" publish --access public
```
