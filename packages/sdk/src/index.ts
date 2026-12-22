export * from "./types.js";
export * from "./amounts.js";
export * from "./errors.js";
export * from "./events.js";
export * from "./client.js";

/** Public testnet details that do not depend on a deployment. */
export const TESTNET = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  networkPassphrase: "Test SDF Network ; September 2015",
} as const;

/** Any address RecurPay can take: a classic account or a contract wallet. */
export { isWalletAddress } from "./address.js";
