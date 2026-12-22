import { RecurPayClient, type TokenInfo } from "@recurpay/sdk";

export interface PublicDeployment {
  network: "testnet" | "local";
  rpcUrl: string;
  networkPassphrase: string;
  friendbotUrl: string;
  explorerUrl: string | null;
  contractId: string;
  tokens: TokenInfo[];
  demo: { merchant: string; merchantName: string; plans: { id: number; name: string; description: string }[] };
}

/** Written by the deploy script and built into the app, so pages work even while the API sleeps. */
export const deployment = JSON.parse(process.env.NEXT_PUBLIC_DEPLOYMENT!) as PublicDeployment;

export const client = new RecurPayClient(deployment);

export const tokenInfo = (contractId: string): TokenInfo | undefined =>
  deployment.tokens.find((t) => t.contractId === contractId);

export const tokenCode = (contractId: string): string => tokenInfo(contractId)?.code ?? "unknown token";

export const explorer = (kind: "tx" | "contract" | "account", id: string): string | null =>
  deployment.explorerUrl && `${deployment.explorerUrl}/${kind}/${id}`;

export const USDC_FAUCET = "https://faucet.circle.com";
