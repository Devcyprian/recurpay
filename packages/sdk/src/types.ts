export const STATUS = ["trialing", "active", "past_due", "cancelled"] as const;
export type Status = (typeof STATUS)[number];

export const CHARGE_OUTCOME = ["charged", "not_due", "past_due", "cancelled"] as const;
export type ChargeOutcome = (typeof CHARGE_OUTCOME)[number];

export const FAILURE_REASON = ["budget", "allowance", "transfer"] as const;
export type FailureReason = (typeof FAILURE_REASON)[number];

export const CANCEL_REASON = ["subscriber", "merchant", "past_due", "period_end"] as const;
export type CancelReason = (typeof CANCEL_REASON)[number];

/** Amounts are `bigint` in the token's smallest unit. Times are unix seconds. */
export interface Plan {
  id: number;
  merchant: string;
  token: string;
  amount: bigint;
  periodSecs: number;
  trialSecs: number;
  graceSecs: number;
  active: boolean;
}

export interface Subscription {
  id: number;
  planId: number;
  subscriber: string;
  merchant: string;
  token: string;
  amount: bigint;
  periodSecs: number;
  graceSecs: number;
  status: Status;
  /** The most this subscription can still take, in total. */
  budgetRemaining: bigint;
  nextChargeAt: number;
  /** 0 when nothing is owed. */
  pastDueSince: number;
  cancelAtPeriodEnd: boolean;
  charges: number;
  totalCharged: bigint;
  totalRefunded: bigint;
}

export interface NetworkConfig {
  rpcUrl: string;
  networkPassphrase: string;
  contractId: string;
}

/** Signs a transaction and returns the signed XDR. Matches wallet kit signatures. */
export type Signer = (
  xdr: string,
  opts: { networkPassphrase: string; address: string },
) => Promise<string>;

export interface TxResult<T> {
  hash: string;
  ledger: number;
  value: T;
}
