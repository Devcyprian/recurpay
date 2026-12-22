"use client";

import { RecurPayError } from "@recurpay/sdk";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { Address, Empty, Skeleton, TxLink } from "@/components/bits";
import { HoldingNotice } from "@/components/HoldingNotice";
import { Notice } from "@/components/Notice";
import { PeriodPicker } from "@/components/PeriodPicker";
import { Stubs } from "@/components/Stubs";
import { client, tokenInfo } from "@/lib/config";
import { duration, money, period } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useHolding } from "@/lib/useHolding";
import { usePlan, type NamedPlan } from "@/lib/usePlan";
import { useWallet } from "@/lib/wallet";

interface Done {
  subscriptionId: number;
  hash: string;
}

export function Checkout({ planId }: { planId: number }) {
  const { data: plan, error, mutate } = usePlan(planId);
  if (error) {
    return error instanceof RecurPayError && error.code === "PlanNotFound" ? (
      <Empty title="This plan does not exist" action={<Link className="btn" href="/">Go to the start page</Link>}>
        Check the link you were given. The test network is also reset from time to time, which removes old plans.
      </Empty>
    ) : (
      <Notice kind="bad" action={<button className="btn" onClick={() => mutate()}>Try again</button>}>
        The plan could not be loaded from the network.
      </Notice>
    );
  }
  if (!plan) return <Skeleton rows={4} />;
  return <Form plan={plan} />;
}

function Form({ plan }: { plan: NamedPlan }) {
  const wallet = useWallet();
  const opener = useSearchParams().get("opener");
  const [periods, setPeriods] = useState(6);
  const [done, setDone] = useState<Done | null>(null);
  const action = useAction();
  const { data: holding, mutate: recheck } = useHolding(wallet.address, plan.token);
  const { data: already } = useSWR(wallet.address && !done ? ["active", wallet.address, plan.id] : null, () =>
    client.isActive(wallet.address!, plan.id),
  );

  const budget = plan.amount * BigInt(periods);
  const lifetime = plan.trialSecs + periods * plan.periodSecs + plan.graceSecs;
  const { data: expiry } = useSWR(["expiry", lifetime], () => client.expiryFor(lifetime));
  const every = period(plan.periodSecs);
  const seller = plan.merchantName || "this merchant";
  const firstPayment = plan.trialSecs ? 0n : plan.amount;

  const subscribe = () =>
    action.run(async () => {
      const address = wallet.address!;
      const { liveUntil } = await client.expiryFor(lifetime);
      const result = await client.subscribe(address, { planId: plan.id, budget, liveUntil }, wallet.sign);
      setDone({ subscriptionId: result.value, hash: result.hash });
      void recheck();
      if (opener && window.opener) {
        // Everything in here is public on chain. Only the page that opened us may read it.
        (window.opener as Window).postMessage(
          {
            type: "recurpay:subscribed",
            detail: { planId: plan.id, subscriptionId: result.value, subscriber: address, txHash: result.hash },
          },
          opener,
        );
      }
    });

  if (done) {
    return (
      <div className="panel grid gap-5 p-6">
        <h1 className="text-3xl">You are subscribed</h1>
        <p>
          {plan.trialSecs
            ? `Your free trial of ${plan.name} runs for ${duration(plan.trialSecs)}. The first payment comes after that.`
            : `The first payment for ${plan.name} went through.`}
        </p>
        <Stubs used={plan.trialSecs ? 0 : 1} left={plan.trialSecs ? periods : periods - 1} />
        <p className="text-muted">
          Up to {money(budget - firstPayment, plan.token)} more can be taken over time, and nothing beyond that.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          {opener ? (
            <button className="btn btn-main" onClick={() => window.close()}>
              Close this window
            </button>
          ) : (
            <Link className="btn btn-main" href="/me">
              See my subscriptions
            </Link>
          )}
          <TxLink hash={done.hash} />
        </div>
      </div>
    );
  }

  const blocked = !plan.active || already || (holding !== undefined && (holding.state !== "ready" || holding.balance < firstPayment));
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <p className="text-muted">
          {plan.merchantName ? `${plan.merchantName}, ` : "Merchant "}
          <Address value={plan.merchant} />
        </p>
        <h1 className="text-4xl">{plan.name}</h1>
        {plan.description && <p className="text-muted">{plan.description}</p>}
      </div>
      {!tokenInfo(plan.token) && (
        <Notice kind="warn">
          This plan uses a token RecurPay does not know: <Address value={plan.token} kind="contract" />. Only continue if you
          recognise it.
        </Notice>
      )}
      {!plan.active && <Notice kind="warn">This plan is closed to new subscribers at the moment.</Notice>}

      <div className="panel grid gap-6 p-5 sm:p-6">
        <p className="num text-3xl font-bold tracking-tight">
          {money(plan.amount, plan.token)}
          <span className="text-base font-normal tracking-normal text-muted"> every {every}</span>
        </p>
        <PeriodPicker value={periods} onChange={setPeriods} label="How many payments do you want to allow?" />
        <Stubs left={periods} />

        <dl className="grid gap-3 border-t border-line pt-5">
          <div className="flex justify-between gap-4">
            <dt>{plan.trialSecs ? `Today, for ${duration(plan.trialSecs)} free` : "Today"}</dt>
            <dd className="num font-semibold" data-testid="due-today">{money(firstPayment, plan.token)}</dd>
          </div>
          <div className="flex justify-between gap-4 text-lg">
            <dt className="font-semibold">The most that can ever be taken</dt>
            <dd className="num font-bold" data-testid="maximum">{money(budget, plan.token)}</dd>
          </div>
        </dl>
        <p className="text-sm text-muted">
          After that, {seller} cannot take anything until you add more. The price stays the same for as long as you are
          subscribed. You can cancel at any time.
        </p>
        {expiry?.clamped && (
          <Notice>
            Stellar limits how long an allowance lasts. This one runs out in about {Math.floor(expiry.maxSeconds / 86_400)} days,
            so you will need to extend it before the last payments.
          </Notice>
        )}

        {already && (
          <Notice action={<Link className="btn" href="/me">Manage it</Link>}>This wallet already has a subscription to this plan.</Notice>
        )}
        {!already && plan.active && <HoldingNotice token={plan.token} needed={firstPayment} />}
        {action.error && <Notice kind="bad">{action.error}</Notice>}

        {wallet.address ? (
          <button className="btn btn-main min-h-13 text-lg" disabled={blocked || action.busy} onClick={subscribe}>
            {action.busy ? "Sign in your wallet, then wait a few seconds…" : plan.trialSecs ? "Start free trial" : `Subscribe and pay ${money(plan.amount, plan.token)}`}
          </button>
        ) : (
          <button className="btn btn-main min-h-13 text-lg" onClick={wallet.openConnect} disabled={wallet.address === undefined || !plan.active}>
            Connect wallet to subscribe
          </button>
        )}
      </div>
    </div>
  );
}
