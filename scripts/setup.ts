/** Prepare .env for running the app against the deployed testnet contract. */
import { copyFileSync, existsSync } from "node:fs";
import { RecurPayClient } from "@recurpay/sdk";
import { fund, readDeployment, secretKey } from "./lib.js";

const env = new URL("../.env", import.meta.url);
if (!existsSync(env)) copyFileSync(new URL("../.env.example", import.meta.url), env);

const d = readDeployment("testnet");
secretKey("AUTH_SECRET");
const keeper = secretKey("KEEPER_SECRET").publicKey();
await fund(d, new RecurPayClient(d), keeper);
console.log(`Ready. Your keeper is ${keeper}, funded with test XLM. Keys are in .env, which git ignores.`);
