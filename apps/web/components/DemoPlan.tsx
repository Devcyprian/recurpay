"use client";

import Link from "next/link";
import { deployment } from "@/lib/config";
import { duration, money, period } from "@/lib/format";
import { usePlan } from "@/lib/usePlan";
import { Notice } from "./Notice";

export function DemoPlan() {
  const id = deployment.demo.plans[0]!.id;
  const { data: plan, error } = usePlan(id);
  if (error) {
    return <Notice kind="warn">The demo plan could not be loaded from the test network. Please reload in a minute.</Notice>;
  }
  if (!plan) return <div role="status" aria-label="Loading the demo plan" className="skeleton h-64" />;
  return (
    <div className="panel grid gap-4 p-6">
      <div>
        <p className="text-muted">{plan.merchantName}</p>
        <h3 className="text-2xl">{plan.name}</h3>
      </div>
      <p className="num text-3xl font-bold tracking-tight">
        {money(plan.amount, plan.token)}
        <span className="text-base font-normal tracking-normal text-muted"> every {period(plan.periodSecs)}</span>
      </p>
      <p>{plan.description}</p>
      <Link href={`/pay/${id}`} className="btn btn-main">
        Subscribe with test money
      </Link>
      <p className="text-sm text-muted">
        No wallet needed: checkout can make a test one for you. If a payment fails you have {duration(plan.graceSecs)} to fix it.
      </p>
    </div>
  );
}
