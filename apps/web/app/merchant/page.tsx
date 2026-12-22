"use client";

import Link from "next/link";
import { Address, Empty, Skeleton } from "@/components/bits";
import { Notice } from "@/components/Notice";
import { Payments } from "@/components/Payments";
import { useApi, type ApiMetrics, type ApiPayment, type ApiPlan, type ApiSubscription, type Page } from "@/lib/api";
import { failureLabel, money, when } from "@/lib/format";

export default function Overview() {
  const metrics = useApi<ApiMetrics>("/v1/metrics/mrr");
  const plans = useApi<Page<ApiPlan>>("/v1/plans");
  const late = useApi<Page<ApiSubscription>>("/v1/subscriptions?status=past_due&limit=10");
  const recent = useApi<Page<ApiPayment>>("/v1/charges?limit=8");
  const error = metrics.error ?? plans.error ?? late.error ?? recent.error;
  if (error) return <Notice kind="bad">{error.message}</Notice>;
  if (!metrics.data || !plans.data || !late.data || !recent.data) return <Skeleton rows={4} />;
  if (!plans.data.data.length) {
    return (
      <Empty title="Create your first plan" action={<Link className="btn btn-main" href="/merchant/plans">Create a plan</Link>}>
        A plan is a price and how often it is paid. You then get a checkout link and QR code to share.
      </Empty>
    );
  }
  const m = metrics.data;
  const list = (pick: "mrr" | "revenue_30d") =>
    m.tokens.length ? m.tokens.map((t) => <span key={t.token} className="block">{money(t[pick], t.token)}</span>) : "0.00";
  return (
    <div className="grid gap-8">
      <h1 className="sr-only">Overview</h1>
      <dl className="panel grid grid-cols-1 divide-y divide-line sm:grid-cols-2 sm:divide-x lg:grid-cols-4 lg:divide-y-0">
        <Stat label="Monthly recurring revenue" value={list("mrr")} note="From active subscriptions, per average month" />
        <Stat label="Active subscribers" value={m.active} note={`Plus ${m.trialing} on a free trial`} />
        <Stat label="Payment due" value={m.past_due} note="Failed, and still inside the grace time" />
        <Stat label="Received in 30 days" value={list("revenue_30d")} note="Payments minus refunds" />
      </dl>

      <section className="grid gap-3">
        <h2 className="text-xl">Payments that need attention</h2>
        {late.data.data.length ? (
          <ul className="panel divide-y divide-line">
            {late.data.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-5 py-4">
                <div>
                  <span className="font-semibold">{s.plan_name}</span>, <Address value={s.subscriber} />
                  <span className="block text-sm text-muted">{failureLabel(s.last_failure)}</span>
                </div>
                <div className="sm:text-right">
                  <span className="num font-semibold">{money(s.amount, s.token)}</span>
                  <span className="block text-sm text-muted">Cancels on {when(s.past_due_since + s.grace_secs)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">None. Every subscription is paid up.</p>
        )}
      </section>

      <section className="grid gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl">Latest payments</h2>
          <Link className="link" href="/merchant/payments">
            See all
          </Link>
        </div>
        {recent.data.data.length ? (
          <div className="panel overflow-hidden">
            <Payments rows={recent.data.data} showSubscriber />
          </div>
        ) : (
          <p className="text-muted">No payments yet. Share a plan&apos;s checkout link to get your first subscriber.</p>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note: string }) {
  return (
    <div className="grid content-start gap-1 p-5">
      <dt className="font-semibold">{label}</dt>
      <dd className="num text-2xl font-bold tracking-tight">{value}</dd>
      <dd className="text-sm text-muted">{note}</dd>
    </div>
  );
}
