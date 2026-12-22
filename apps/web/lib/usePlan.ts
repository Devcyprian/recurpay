"use client";

import type { Plan } from "@recurpay/sdk";
import useSWR from "swr";
import { api, type ApiPlan } from "./api";
import { client, deployment } from "./config";

export interface NamedPlan extends Plan {
  name: string;
  description: string;
  merchantName: string;
}

/**
 * Price and terms come straight from the contract, so checkout never depends on
 * our server being right, or awake. Only the names come from the API.
 */
export function usePlan(planId: number) {
  return useSWR<NamedPlan, Error>(["plan", planId], async () => {
    const names = api<ApiPlan>(`/v1/plans/${planId}`).catch(() => null);
    const plan = await client.getPlan(planId);
    const demo = deployment.demo.plans.find((p) => p.id === planId);
    const info = await Promise.race([names, new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
    return {
      ...plan,
      name: info?.name ?? demo?.name ?? `Plan ${planId}`,
      description: info?.description ?? demo?.description ?? "",
      merchantName: info?.merchant_name ?? (demo ? deployment.demo.merchantName : ""),
    };
  });
}
