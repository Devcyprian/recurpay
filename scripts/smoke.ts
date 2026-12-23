/** Walks the whole subscription life on a live network and records each transaction hash. */
import assert from "node:assert/strict";
import { RecurPayClient, parseAmount, type HoldingState, type TokenInfo, type TxResult } from "@recurpay/sdk";
import { Asset, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { fund, networkArg, readDeployment, saveDeployment, secretKey, signerFor } from "./lib.js";

const d = readDeployment(networkArg());
const client = new RecurPayClient(d);
// New accounts each time, so the demo merchant's dashboard stays clean.
const merchant = Keypair.random();
const keeper = secretKey("KEEPER_SECRET");
const alice = Keypair.random();
const [m, a, k] = [merchant, alice, keeper].map((p) => p.publicKey()) as [string, string, string];
const [signM, signA, signK] = [merchant, alice, keeper].map(signerFor) as [
  ReturnType<typeof signerFor>,
  ReturnType<typeof signerFor>,
  ReturnType<typeof signerFor>,
];
const TRIAL = 10;

async function step<T>(name: string, run: Promise<TxResult<T>>): Promise<T> {
  const { hash, value } = await run;
  d.transactions[name] = hash;
  console.log(`  ${name.padEnd(14)} ${hash}`);
  return value;
}

/** Get a little USDC for the test wallet: from the local issuer, or by swapping test XLM. */
async function getUsdc(token: TokenInfo): Promise<HoldingState> {
  await client.addTrustline(a, token, signA);
  const asset = new Asset(token.code, token.issuer!);
  const local = d.network === "local";
  const source = local ? secretKey("LOCAL_USDC_ISSUER_SECRET") : alice;
  const op = local
    ? Operation.payment({ destination: a, asset, amount: "100" })
    : Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax: "2000",
        destination: a,
        destAsset: asset,
        destAmount: "5",
        path: [],
      });
  const tx = new TransactionBuilder(await client.server.getAccount(source.publicKey()), {
    fee: "100000",
    networkPassphrase: d.networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(0)
    .build();
  tx.sign(source);
  await client.submit(tx.toXDR());
  return client.getHolding(a, token);
}

/** Set the allowance to zero directly on the token, as a wallet's "revoke" button would. */
async function revoke(token: string): Promise<TxResult<undefined>> {
  const { ledger } = await client.now();
  const tx = new TransactionBuilder(await client.server.getAccount(a), {
    fee: "100000",
    networkPassphrase: d.networkPassphrase,
  })
    .addOperation(
      new Contract(token).call(
        "approve",
        nativeToScVal(a, { type: "address" }),
        nativeToScVal(d.contractId, { type: "address" }),
        nativeToScVal(0n, { type: "i128" }),
        nativeToScVal(ledger + 1000, { type: "u32" }),
      ),
    )
    .setTimeout(0)
    .build();
  const sim = await client.server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(alice);
  return { ...(await client.submit(ready.toXDR())), value: undefined };
}

async function waitUntil(time: number) {
  while ((await client.now()).time < time) await new Promise((r) => setTimeout(r, 1000));
}

console.log(`Smoke test on ${d.network}, contract ${d.contractId}`);
for (const address of [a, m, k]) await fund(d, client, address);

let token = d.tokens.find((t) => t.code === "USDC")!;
try {
  assert.ok((await getUsdc(token)).balance >= parseAmount("5"));
  await client.addTrustline(m, token, signM);
} catch (error) {
  console.log(`  No test USDC available (${String(error)}); using XLM for this run`);
  token = d.tokens.find((t) => t.code === "XLM")!;
}
const price = parseAmount("0.5");
const hour = { token: token.contractId, amount: price, periodSecs: 3600, graceSecs: 86400 };

const instant = await step("createPlan", client.createPlan(m, hour, signM));
const trial = await step("createTrialPlan", client.createPlan(m, { ...hour, trialSecs: TRIAL }, signM));

const { liveUntil } = await client.expiryFor(30 * 86400);
const paid = await step("subscribe", client.subscribe(a, { planId: instant, budget: price * 3n, liveUntil }, signA));
assert.equal((await client.getSubscription(paid)).budgetRemaining, price * 2n);
assert.equal(await client.isActive(a, instant), true);

const sub = await step("subscribeTrial", client.subscribe(a, { planId: trial, budget: price * 2n, liveUntil }, signA));
assert.equal((await client.getSubscription(sub)).status, "trialing");
assert.equal(await client.getAllowance(a, token.contractId), price * 4n);

const charge = (id: number) => client.charge(k, id, signK);
await step("revoke", revoke(token.contractId));
await waitUntil((await client.getSubscription(sub)).nextChargeAt);
assert.equal(await step("chargeFailed", charge(sub)), "past_due");
assert.equal((await client.getSubscription(sub)).status, "past_due");

await step("topUp", client.topUp(a, { subId: sub, extra: price, liveUntil }, signA));
assert.equal(await step("chargeRecovered", charge(sub)), "charged");
const recovered = await client.getSubscription(sub);
assert.equal(recovered.status, "active");
assert.equal(recovered.budgetRemaining, price * 2n);

await step("refund", client.refund(m, sub, price, signM));
await step("cancel", client.cancel(a, sub, false, signA));
await step("merchantCancel", client.merchantCancel(m, paid, signM));
await step("pausePlan", client.setPlanActive(m, instant, false, signM));
assert.equal((await client.getPlan(instant)).active, false);
assert.equal(await step("releaseUnused", client.releaseUnused(a, token.contractId, signA)), 0n);
assert.equal(await client.isActive(a, trial), false);

// The keeper pays the contract's own rent. Extending a fresh contract is nearly free.
assert.equal(await client.extendContract(k, signK), null);
const extended = await client.extendContract(k, signK, Infinity);
assert.ok(extended);
await step("extendContract", Promise.resolve(extended));

saveDeployment(d);
console.log(`Smoke test passed. Hashes saved in deployments/${d.network}.json`);
