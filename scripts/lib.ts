import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { RecurPayClient, type Signer, type TokenInfo } from "@recurpay/sdk";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";

export interface Deployment {
  network: "testnet" | "local";
  rpcUrl: string;
  networkPassphrase: string;
  friendbotUrl: string;
  explorerUrl: string | null;
  contractId: string;
  wasmHash: string;
  deployedLedger: number;
  deployedAt: string;
  tokens: TokenInfo[];
  demo: { merchant: string; merchantName: string; plans: { id: number; name: string; description: string }[] };
  /** Real transactions from the last deployment and smoke test, by step. */
  transactions: Record<string, string>;
}

export const NETWORKS = {
  testnet: {
    network: "testnet",
    rpcUrl: "https://soroban-testnet.stellar.org",
    networkPassphrase: "Test SDF Network ; September 2015",
    friendbotUrl: "https://friendbot.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/testnet",
  },
  local: {
    network: "local",
    rpcUrl: `http://localhost:${process.env.LOCALNET_PORT ?? 8000}/rpc`,
    networkPassphrase: "Standalone Network ; February 2017",
    friendbotUrl: `http://localhost:${process.env.LOCALNET_PORT ?? 8000}/friendbot`,
    explorerUrl: null,
  },
} as const;

export type NetworkName = keyof typeof NETWORKS;

export function networkArg(): NetworkName {
  const name = process.argv[2];
  if (name !== "testnet" && name !== "local") throw new Error("Say which network: testnet or local");
  return name;
}

const path = (name: NetworkName) => new URL(`../deployments/${name}.json`, import.meta.url);

export const readDeployment = (name: NetworkName) => JSON.parse(readFileSync(path(name), "utf8")) as Deployment;

export const saveDeployment = (d: Deployment) => writeFileSync(path(d.network), `${JSON.stringify(d, null, 2)}\n`);

/** Read a secret key from the environment or `.env`; create and save one if there is none. */
export function secretKey(name: string): Keypair {
  const file = new URL("../.env", import.meta.url);
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const found = process.env[name] ?? new RegExp(`^${name}=(S\\w+)`, "m").exec(text)?.[1];
  if (found) return Keypair.fromSecret(found);
  const pair = Keypair.random();
  const without = text.replace(new RegExp(`^${name}=.*\n?`, "m"), "");
  const gap = without && !without.endsWith("\n") ? "\n" : "";
  writeFileSync(file, `${without}${gap}${name}=${pair.secret()}\n`, { mode: 0o600 });
  console.log(`Created ${name} in .env (${pair.publicKey()})`);
  return pair;
}

export const signerFor =
  (pair: Keypair): Signer =>
  async (xdr, { networkPassphrase }) => {
    const tx = TransactionBuilder.fromXDR(xdr, networkPassphrase);
    tx.sign(pair);
    return tx.toXDR();
  };

export async function fund(d: Pick<Deployment, "friendbotUrl">, client: RecurPayClient, address: string) {
  const exists = await client.server.getAccountEntry(address).then(
    () => true,
    () => false,
  );
  if (exists) return;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${d.friendbotUrl}?addr=${address}`);
    if (res.ok) break;
    if (attempt === 5) throw new Error(`Friendbot refused: ${res.status} ${await res.text()}`);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  await client.server.getAccountEntry(address);
}
