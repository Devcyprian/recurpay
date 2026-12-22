import { readFileSync } from "node:fs";
import { RecurPayClient, parseAmount, type TokenInfo } from "@recurpay/sdk";
import { Asset, Operation, TransactionBuilder, rpc, type Keypair, type xdr } from "@stellar/stellar-sdk";
import { NETWORKS, fund, networkArg, saveDeployment, secretKey, signerFor, type Deployment } from "./lib.js";

const HOUR = 3600;
const DAY = 24 * HOUR;

const net = NETWORKS[networkArg()];
const deployer = secretKey("DEPLOYER_SECRET");
const merchant = secretKey("DEMO_MERCHANT_SECRET");
const keeper = secretKey("KEEPER_SECRET");
secretKey("AUTH_SECRET");

// Contract-free client, only for sending setup transactions.
const setup = new RecurPayClient({ ...net, contractId: "" });
const transactions: Record<string, string> = {};

async function send(source: Keypair, op: xdr.Operation) {
  const tx = new TransactionBuilder(await setup.server.getAccount(source.publicKey()), {
    fee: "100000",
    networkPassphrase: net.networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(0)
    .build();
  const sim = await setup.server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(source);
  return setup.submit(ready.toXDR());
}

console.log(`Funding accounts on ${net.network}`);
for (const pair of [deployer, merchant, keeper]) await fund(net, setup, pair.publicKey());

console.log("Uploading and creating the contract");
const wasm = readFileSync(new URL("../target/wasm32v1-none/release/recurpay.wasm", import.meta.url));
const upload = await send(deployer, Operation.uploadContractWasm({ wasm }));
const { hash, randomBytes } = await import("node:crypto");
const wasmHash = hash("sha256", wasm, "buffer");
const { Address, scValToNative } = await import("@stellar/stellar-sdk");
const created = await send(
  deployer,
  Operation.createCustomContract({
    address: Address.fromString(deployer.publicKey()),
    wasmHash,
    salt: randomBytes(32),
  }),
);
const contractId = String(scValToNative(created.returnValue!));
transactions.upload = upload.hash;
transactions.deploy = created.hash;
console.log(`Contract ${contractId}`);

async function tokens(): Promise<TokenInfo[]> {
  if (net.network === "testnet") {
    return [
      {
        code: "USDC",
        contractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
        issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      },
      { code: "XLM", contractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC" },
    ];
  }
  // A fresh network has neither token contract, so create both.
  const issuer = secretKey("LOCAL_USDC_ISSUER_SECRET");
  await fund(net, setup, issuer.publicKey());
  const out: TokenInfo[] = [];
  for (const asset of [new Asset("USDC", issuer.publicKey()), Asset.native()]) {
    const id = asset.contractId(net.networkPassphrase);
    const exists = await setup.server.getContractInstance(id).then(
      () => true,
      () => false,
    );
    if (!exists) await send(deployer, Operation.createStellarAssetContract({ asset }));
    out.push(
      asset.isNative()
        ? { code: "XLM", contractId: id }
        : { code: "USDC", contractId: id, issuer: issuer.publicKey() },
    );
  }
  return out;
}

const known = await tokens();
const usdc = known.find((t) => t.code === "USDC")!;
const xlm = known.find((t) => t.code === "XLM")!;
const client = new RecurPayClient({ ...net, contractId });
const sign = signerFor(merchant);

console.log("Creating the demo plans");
if ((await client.getHolding(merchant.publicKey(), usdc)).state === "no_trustline") {
  await client.addTrustline(merchant.publicKey(), usdc, sign);
}
const hourly = await client.createPlan(
  merchant.publicKey(),
  { token: xlm.contractId, amount: parseAmount("1"), periodSecs: HOUR, graceSecs: DAY },
  sign,
);
const monthly = await client.createPlan(
  merchant.publicKey(),
  { token: usdc.contractId, amount: parseAmount("5"), periodSecs: 30 * DAY, trialSecs: 7 * DAY, graceSecs: 3 * DAY },
  sign,
);
transactions.demoPlan = hourly.hash;

const deployment: Deployment = {
  ...net,
  contractId,
  wasmHash: wasmHash.toString("hex"),
  deployedLedger: created.ledger,
  deployedAt: new Date().toISOString(),
  tokens: known,
  demo: {
    merchant: merchant.publicKey(),
    merchantName: "Corner Press",
    plans: [
      {
        id: hourly.value,
        name: "Hourly dispatch",
        description: "A demo plan that renews every hour, so you can watch a renewal happen. Paid in test XLM.",
      },
      {
        id: monthly.value,
        name: "Monthly reader",
        description: "A typical monthly plan with a 7-day free trial. Paid in test USDC.",
      },
    ],
  },
  transactions,
};
saveDeployment(deployment);
console.log(`Wrote deployments/${net.network}.json`);
