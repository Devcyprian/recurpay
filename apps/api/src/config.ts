import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TokenInfo } from "@recurpay/sdk";
import { Keypair } from "@stellar/stellar-sdk";

export interface Deployment {
  network: string;
  rpcUrl: string;
  networkPassphrase: string;
  friendbotUrl: string;
  explorerUrl: string | null;
  contractId: string;
  deployedLedger: number;
  tokens: TokenInfo[];
  demo: { merchant: string; merchantName: string; plans: { id: number; name: string; description: string }[] };
}

export interface Config {
  deployment: Deployment;
  databaseUrl: string;
  host: string;
  port: number;
  /** Public address of the web app. Sign-in challenges are bound to its host. */
  webOrigin: string;
  auth: Keypair;
  keeper: Keypair;
  /** Which jobs this process runs. */
  role: "all" | "api" | "worker";
  trustProxy: boolean;
  /** Lets webhooks reach private addresses and plain http. Local development only. */
  webhookAllowPrivate: boolean;
}

/** Find a file by walking up from here, so it works from src/, dist/ and any cwd. */
function findUp(relative: string): string | null {
  for (let dir = dirname(fileURLToPath(import.meta.url)); ; dir = dirname(dir)) {
    const path = join(dir, relative);
    if (existsSync(path)) return path;
    if (dir === dirname(dir)) return null;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dotenv = findUp(".env");
  if (dotenv && env === process.env) process.loadEnvFile(dotenv);

  const need = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`Set ${name}. See .env.example`);
    return value;
  };
  const network = env.RECURPAY_NETWORK ?? "testnet";
  const file = findUp(`deployments/${network}.json`);
  if (!file) throw new Error(`deployments/${network}.json is missing. Run scripts/deploy.sh ${network}`);
  const deployment = JSON.parse(readFileSync(file, "utf8")) as Deployment;
  if (env.RPC_URL) deployment.rpcUrl = env.RPC_URL;

  const role = env.ROLE ?? "all";
  if (role !== "all" && role !== "api" && role !== "worker") throw new Error("ROLE must be all, api or worker");
  const webhookAllowPrivate = env.WEBHOOK_ALLOW_PRIVATE === "1";
  if (webhookAllowPrivate && network !== "local") throw new Error("WEBHOOK_ALLOW_PRIVATE is for the local network only");

  return {
    deployment,
    databaseUrl: need("DATABASE_URL"),
    host: env.HOST ?? "0.0.0.0",
    port: Number(env.PORT ?? 4000),
    webOrigin: env.WEB_ORIGIN ?? "http://localhost:3000",
    auth: Keypair.fromSecret(need("AUTH_SECRET")),
    keeper: Keypair.fromSecret(need("KEEPER_SECRET")),
    role,
    trustProxy: env.TRUST_PROXY === "1",
    webhookAllowPrivate,
  };
}
