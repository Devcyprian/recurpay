"use client";

import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Address, Empty, Skeleton, StatusTag } from "@/components/bits";
import { Dialog } from "@/components/Dialog";
import { Gate } from "@/components/Gate";
import { Notice } from "@/components/Notice";
import { Payments } from "@/components/Payments";
import { PeriodPicker } from "@/components/PeriodPicker";
import { Stubs } from "@/components/Stubs";
import { useApi, useSettle, type ApiPayment, type ApiSubscription, type Page } from "@/lib/api";
import { client, deployment } from "@/lib/config";
import { duration, failureLabel, money, period, when } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useWallet } from "@/lib/wallet";

const LEDGER_SECS = 5;

export function Portal() {
  return (
    <Gate purpose="See every subscription this wallet pays for, what each may still take, and cancel any of them.">
      <List />
    </Gate>
  );
}

function List() {
  const { data, error } = useApi<Page<ApiSubscription>>("/v1/subscriptions?role=subscriber&limit=200");
  const { data: now } = useSWR("ledger-now", () => client.now(), { refreshInterval: 30_000 });
  if (error) return <Notice kind="bad">{error.message}</Notice>;
  if (!data) return <Skeleton />;
  if (!data.data.length) {
    return (
      <Empty title="Nothing here yet" action={<Link className="btn btn-main" href={`/pay/${deployment.demo.plans[0]!.id}`}>Try the demo plan</Link>}>
        When you subscribe to a plan with this wallet, it shows up here.
      </Empty>
    );
  }
  const live = data.data.filter((s) => s.status !== "cancelled");
  const past = data.data.filter((s) => s.status === "cancelled");
  return (
    <div className="grid gap-8">
      <Allowances subscriptions={data.data} />
      {live.length > 0 && (
        <section aria-label="Current subscriptions" className="grid gap-4">
          {live.map((s) => (
            <Card key={s.id} sub={s} now={now} />
          ))}
        </section>
      )}
      {past.length > 0 && (
        <section className="grid gap-4">
          <h2 className="text-xl">Ended</h2>
          {past.map((s) => (
            <Card key={s.id} sub={s} now={now} />
          ))}
        </section>
      )}
    </div>
  );
}

/** Offers to lower the wallet's allowance when it is more than live subscriptions need. */
function Allowances({ subscriptions }: { subscriptions: ApiSubscription[] }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const tokens = [...new Set(subscriptions.map((s) => s.token))];
  const { data } = useSWR(["allowances", address, ...tokens], async () =>
    Promise.all(tokens.map(async (token) => ({ token, allowance: await client.getAllowance(address!, token) }))),
  );
  const excess = (data ?? []).flatMap(({ token, allowance }) => {
    const needed = subscriptions.filter((s) => s.token === token).reduce((sum, s) => sum + BigInt(s.budget_remaining), 0n);
    return allowance > needed ? [{ token, extra: allowance - needed }] : [];
  });
  return excess.map(({ token, extra }) => (
    <Notice
      key={token}
      kind="warn"
      action={
        <button
          className="btn"
          disabled={action.busy}
          onClick={() => action.run(async () => settle((await client.releaseUnused(address!, token, sign)).ledger))}
        >
          {action.busy ? "Releasing…" : "Release unused allowance"}
        </button>
      }
    >
      Your wallet still allows {money(extra, token)} that no subscription can use any more.
      {action.error && <span className="block text-bad">{action.error}</span>}
    </Notice>
  ));
}

function Card({ sub, now }: { sub: ApiSubscription; now?: { ledger: number; time: number } }) {
  const [dialog, setDialog] = useState<"topup" | "cancel" | null>(null);
  const [history, setHistory] = useState(false);
  const live = sub.status !== "cancelled";
  const left = Number(BigInt(sub.budget_remaining) / BigInt(sub.amount));
  const expiresAt = now && sub.allowance_expires_ledger ? now.time + (sub.allowance_expires_ledger - now.ledger) * LEDGER_SECS : null;
  const canAdd = live && !sub.cancel_at_period_end;
  const expiresFirst = canAdd && left > 0 && expiresAt !== null && expiresAt < sub.next_charge_at;

  return (
    <article className="panel overflow-hidden" aria-label={sub.plan_name}>
      <div className="grid gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xl">{sub.plan_name}</h3>
            <p className="text-muted">
              {sub.merchant_name && `${sub.merchant_name}, `}
              <Address value={sub.merchant} />
            </p>
          </div>
          <StatusTag status={sub.status} ending={sub.cancel_at_period_end} />
        </div>

        {sub.status === "past_due" && (
          <Notice kind="warn">
            {failureLabel(sub.last_failure)}. Fix it before {when(sub.past_due_since + sub.grace_secs)} to keep this
            subscription. The payment is then tried again by itself.
          </Notice>
        )}
        {expiresFirst && (
          <Notice kind="warn">Your allowance runs out before the next payment. Add payments, or extend it by adding none.</Notice>
        )}
        {live && <Stubs used={sub.charges} left={left} />}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Fact label="Price">
            {money(sub.amount, sub.token)} <span className="text-muted">/ {period(sub.period_secs)}</span>
          </Fact>
          {live ? (
            <>
              <Fact label={sub.cancel_at_period_end ? "Ends" : sub.status === "past_due" ? "Was due" : "Next payment"}>
                {when(sub.next_charge_at)}
              </Fact>
              <Fact label="Budget left">{money(sub.budget_remaining, sub.token)}</Fact>
            </>
          ) : (
            <Fact label="Ended">{sub.cancelled_at ? when(sub.cancelled_at) : "Unknown"}</Fact>
          )}
          <Fact label="Paid so far">{money(BigInt(sub.total_charged) - BigInt(sub.total_refunded), sub.token)}</Fact>
        </dl>

        <div className="flex flex-wrap gap-2">
          {canAdd && (
            <button className="btn btn-main" onClick={() => setDialog("topup")}>
              Add payments
            </button>
          )}
          {live && (
            <button className="btn" onClick={() => setDialog("cancel")}>
              Cancel
            </button>
          )}
          <button className="btn btn-quiet" aria-expanded={history} onClick={() => setHistory(!history)}>
            {history ? "Hide history" : "Show history"}
          </button>
        </div>
      </div>
      {history && <History subId={sub.id} />}
      <Dialog open={dialog === "topup"} onClose={() => setDialog(null)} title="Add payments">
        <TopUp sub={sub} onDone={() => setDialog(null)} />
      </Dialog>
      <Dialog open={dialog === "cancel"} onClose={() => setDialog(null)} title={`Cancel ${sub.plan_name}?`}>
        <Cancel sub={sub} onDone={() => setDialog(null)} />
      </Dialog>
    </article>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

function History({ subId }: { subId: number }) {
  const { data, error } = useApi<Page<ApiPayment>>(`/v1/charges?role=subscriber&subscription=${subId}&limit=100`);
  return (
    <div className="border-t border-line">
      {error ? (
        <div className="p-4">
          <Notice kind="bad">{error.message}</Notice>
        </div>
      ) : !data ? (
        <div className="p-4">
          <Skeleton rows={1} />
        </div>
      ) : data.data.length ? (
        <Payments rows={data.data} />
      ) : (
        <p className="p-5 text-muted">No payments yet.</p>
      )}
    </div>
  );
}

function TopUp({ sub, onDone }: { sub: ApiSubscription; onDone: () => void }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const [periods, setPeriods] = useState(3);
  const amount = BigInt(sub.amount);
  const remaining = BigInt(sub.budget_remaining);

  const add = (extra: bigint) =>
    action.run(async () => {
      const payments = Number((remaining + extra) / amount) + 1;
      const { liveUntil } = await client.expiryFor(payments * sub.period_secs + sub.grace_secs);
      const { ledger } = await client.topUp(address!, { subId: sub.id, extra, liveUntil }, sign);
      await settle(ledger);
      onDone();
    });
  return (
    <>
      <PeriodPicker value={periods} onChange={setPeriods} label="How many more payments?" />
      <Stubs left={Number(remaining / amount) + periods} />
      <p>
        {sub.plan_name} could then take up to <strong className="num">{money(remaining + amount * BigInt(periods), sub.token)}</strong> in
        total from now on.
      </p>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-main" disabled={action.busy} onClick={() => add(amount * BigInt(periods))}>
          {action.busy ? "Working…" : `Add ${money(amount * BigInt(periods), sub.token)}`}
        </button>
        {remaining >= amount && (
          <button className="btn" disabled={action.busy} onClick={() => add(0n)}>
            Only extend the expiry
          </button>
        )}
      </div>
    </>
  );
}

function Cancel({ sub, onDone }: { sub: ApiSubscription; onDone: () => void }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const canWait = sub.status !== "past_due" && !sub.cancel_at_period_end;
  const [atEnd, setAtEnd] = useState(canWait);
  const go = () =>
    action.run(async () => {
      const { ledger } = await client.cancel(address!, sub.id, atEnd, sign);
      await settle(ledger);
      onDone();
    });
  return (
    <>
      {canWait && (
        <div role="radiogroup" aria-label="When to cancel" className="grid gap-3">
          <button className="choice" role="radio" aria-checked={atEnd} onClick={() => setAtEnd(true)}>
            <strong>On {when(sub.next_charge_at)}</strong>
            <span>Keep what you have paid for until then.</span>
          </button>
          <button className="choice" role="radio" aria-checked={!atEnd} onClick={() => setAtEnd(false)}>
            <strong>Now</strong>
            <span>Ends at once. Time you already paid for is not refunded automatically.</span>
          </button>
        </div>
      )}
      <p>
        {BigInt(sub.budget_remaining) > 0n
          ? `Either way, the unused ${money(sub.budget_remaining, sub.token)} of allowance is released straight away.`
          : `No further payments can be taken. The plan's grace time of ${duration(sub.grace_secs)} no longer applies.`}
      </p>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      <button className="btn btn-bad justify-self-start" disabled={action.busy} onClick={go}>
        {action.busy ? "Cancelling…" : "Cancel subscription"}
      </button>
    </>
  );
}
