import { execFileSync } from "node:child_process";
import { RecurPayClient } from "@recurpay/sdk";
import { Asset, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, type xdr } from "@stellar/stellar-sdk";
import { expect, type Page } from "@playwright/test";
import { readDeployment, secretKey } from "../scripts/lib.js";

export const deployment = readDeployment("local");
export const chain = new RecurPayClient(deployment);
export const usdc = deployment.tokens.find((t) => t.code === "USDC")!;

/** Move the network's clock forward. */
export const advance = (seconds: number) =>
  execFileSync("scripts/localnet.sh", ["advance", String(seconds)], { stdio: "inherit" });

export async function connect(page: Page): Promise<Keypair> {
  await page.getByRole("banner").getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: /Use a test wallet/ }).click();
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
  return Keypair.fromSecret(await page.evaluate(() => localStorage.getItem("recurpay.test-key")!));
}

export const signIn = async (page: Page) => {
  await page.getByRole("button", { name: "Sign in" }).click();
};

async function send(source: Keypair, op: xdr.Operation, contractCall = false) {
  let tx = new TransactionBuilder(await chain.server.getAccount(source.publicKey()), {
    fee: "100000",
    networkPassphrase: deployment.networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(0)
    .build();
  if (contractCall) {
    const sim = await chain.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    tx = rpc.assembleTransaction(tx, sim).build();
  }
  tx.sign(source);
  await chain.submit(tx.toXDR());
}

export const sendUsdc = (to: string, amount: string) =>
  send(
    secretKey("LOCAL_USDC_ISSUER_SECRET"),
    Operation.payment({ destination: to, amount, asset: new Asset(usdc.code, usdc.issuer!) }),
  );

/** Take the allowance away behind RecurPay's back, as a wallet's own settings page can. */
export async function revokeAllowance(owner: Keypair) {
  const { ledger } = await chain.now();
  await send(
    owner,
    new Contract(usdc.contractId).call(
      "approve",
      nativeToScVal(owner.publicKey(), { type: "address" }),
      nativeToScVal(deployment.contractId, { type: "address" }),
      nativeToScVal(0n, { type: "i128" }),
      nativeToScVal(ledger + 100, { type: "u32" }),
    ),
    true,
  );
}
