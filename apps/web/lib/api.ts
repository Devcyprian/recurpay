"use client";

import useSWR, { useSWRConfig } from "swr";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T = undefined>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  }).catch(() => {
    throw new ApiError("Could not reach the server. Check your connection and try again.", 0);
  });
  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) {
    throw new ApiError(data?.error ?? "The server is not answering right now. Please try again in a minute.", response.status);
  }
  return data;
}

/** Read from the API. Pass null to wait. */
export function useApi<T>(path: string | null, refreshInterval = 5000) {
  return useSWR<T, ApiError>(path, (p: string) => api<T>(p), {
    refreshInterval,
    shouldRetryOnError: (error: ApiError) => error.status === 0 || error.status >= 500,
  });
}

/** After a transaction: wait until the indexer has seen its ledger, then reload what is on screen. */
export function useSettle() {
  const { mutate } = useSWRConfig();
  return async (ledger: number) => {
    for (let i = 0; i < 20; i++) {
      const ready = await api<{ ledger: number }>("/ready").catch(() => null);
      if (ready && ready.ledger >= ledger) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    await mutate(() => true);
  };
}

export interface ApiPlan {
  id: number;
  merchant: string;
  merchant_name: string;
  name: string;
  description: string;
  token: string;
  amount: string;
  period_secs: number;
  trial_secs: number;
  grace_secs: number;
  active: boolean;
  created_at: number;
  live_subscriptions: number;
}

export interface ApiSubscription {
  id: number;
  plan_id: number;
  plan_name: string;
  merchant_name: string;
  subscriber: string;
  merchant: string;
  token: string;
  amount: string;
  period_secs: number;
  grace_secs: number;
  status: "trialing" | "active" | "past_due" | "cancelled";
  budget_remaining: string;
  next_charge_at: number;
  past_due_since: number;
  cancel_at_period_end: boolean;
  charges: number;
  total_charged: string;
  total_refunded: string;
  last_failure: string | null;
  cancel_reason: string | null;
  created_at: number;
  cancelled_at: number | null;
  allowance_expires_ledger: number;
}

export interface ApiPayment {
  id: string;
  kind: "charge" | "refund";
  subscription_id: number;
  plan_id: number;
  plan_name: string;
  subscriber: string;
  token: string;
  amount: string;
  status: "succeeded" | "failed";
  reason: string | null;
  tx_hash: string;
  created_at: number;
}

export interface ApiMetrics {
  tokens: { token: string; mrr: string; revenue_30d: string }[];
  active: number;
  trialing: number;
  past_due: number;
  cancelled: number;
}

export interface Page<T> {
  data: T[];
  total: number;
}
