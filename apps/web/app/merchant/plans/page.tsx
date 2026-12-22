"use client";

import { parseAmount } from "@recurpay/sdk";
import QRCode from "qrcode";
import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { Empty, Skeleton } from "@/components/bits";
import { CopyField } from "@/components/CopyField";
import { Dialog } from "@/components/Dialog";
import { HoldingNotice } from "@/components/HoldingNotice";
import { Notice } from "@/components/Notice";
import { api, useApi, useSettle, type ApiPlan, type Page } from "@/lib/api";
import { client, deployment } from "@/lib/config";
import { duration, money, period } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useHolding } from "@/lib/useHolding";
import { useWallet } from "@/lib/wallet";

const DAY = 86_400;
const PERIODS = [
  [3600, "Every hour (for testing)"],
  [DAY, "Every day"],
  [7 * DAY, "Every week"],
  [30 * DAY, "Every 30 days"],
  [90 * DAY, "Every 90 days"],
  [365 * DAY, "Every 365 days"],
] as const;

export default function Plans() {
  const { data, error } = useApi<Page<ApiPlan>>("/v1/plans");
  const [dialog, setDialog] = useState<"new" | ApiPlan | null>(null);
  const create = (
    <button className="btn btn-main" onClick={() => setDialog("new")}>
      Create a plan
    </button>
  );
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Plans</h1>
        {data && data.data.length > 0 && create}
      </div>
      {error ? (
        <Notice kind="bad">{error.message}</Notice>
      ) : !data ? (
        <Skeleton />
      ) : data.data.length ? (
        <ul className="grid gap-4 sm:grid-cols-2">
          {data.data.map((p) => (
            <PlanCard key={p.id} plan={p} onShare={() => setDialog(p)} />
          ))}
        </ul>
      ) : (
        <Empty title="No plans yet" action={create}>
          Set a price and how often it is paid. The price of a plan cannot be changed later, which is what subscribers rely on.
        </Empty>
      )}
      <Dialog open={dialog === "new"} onClose={() => setDialog(null)} title="Create a plan">
        <NewPlan onDone={() => setDialog(null)} />
      </Dialog>
      <Dialog open={typeof dialog === "object" && dialog !== null} onClose={() => setDialog(null)} title="Share this plan">
        {typeof dialog === "object" && dialog && <Share plan={dialog} />}
      </Dialog>
    </div>
  );
}

function PlanCard({ plan, onShare }: { plan: ApiPlan; onShare: () => void }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const toggle = () => action.run(async () => settle((await client.setPlanActive(address!, plan.id, !plan.active, sign)).ledger));
  return (
    <li className="panel grid content-start gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg">{plan.name}</h2>
          <p className="num">
            {money(plan.amount, plan.token)} <span className="text-muted">every {period(plan.period_secs)}</span>
          </p>
        </div>
        <span className={`tag ${plan.active ? "tag-active" : ""}`}>{plan.active ? "Open" : "Paused"}</span>
      </div>
      {plan.description && <p className="text-muted">{plan.description}</p>}
      <p className="text-sm text-muted">
        {plan.live_subscriptions} {plan.live_subscriptions === 1 ? "subscriber" : "subscribers"}. Trial: {duration(plan.trial_secs)}.
        Grace: {duration(plan.grace_secs)}.
      </p>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button className="btn" onClick={onShare}>
          Share
        </button>
        <button className="btn btn-quiet" disabled={action.busy} onClick={toggle}>
          {action.busy ? "Working…" : plan.active ? "Pause new sign-ups" : "Reopen"}
        </button>
      </div>
    </li>
  );
}

function Share({ plan }: { plan: ApiPlan }) {
  const url = `${window.location.origin}/pay/${plan.id}`;
  const { data: qr } = useSWR(["qr", url], () => QRCode.toDataURL(url, { margin: 2, width: 440, color: { dark: "#1b1f3b", light: "#ffffff" } }));
  return (
    <>
      {!plan.active && <Notice kind="warn">This plan is paused, so nobody can subscribe until you reopen it.</Notice>}
      <CopyField label="Checkout link" value={url} />
      {qr && (
        // eslint-disable-next-line @next/next/no-img-element -- a data URL made in the browser
        <img src={qr} alt={`QR code for ${url}`} width={220} height={220} className="justify-self-center rounded-lg" />
      )}
      {qr && (
        <a className="btn justify-self-start" href={qr} download={`recurpay-plan-${plan.id}.png`}>
          Download QR code
        </a>
      )}
    </>
  );
}

function NewPlan({ onDone }: { onDone: () => void }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const [token, setToken] = useState(deployment.tokens[0]!.contractId);
  const { data: holding } = useHolding(address, token);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    void action.run(async () => {
      const amount = parseAmount(text("amount"));
      if (amount === 0n) throw new Error("The price must be above zero.");
      const plan = await client.createPlan(
        address!,
        {
          token,
          amount,
          periodSecs: Number(text("period")),
          trialSecs: Number(text("trial")) * DAY,
          graceSecs: Number(text("grace")) * DAY,
        },
        sign,
      );
      await settle(plan.ledger);
      await api(`/v1/plans/${plan.value}`, {
        method: "PATCH",
        body: { name: text("name"), description: text("description"), merchant_name: text("merchant") },
      });
      await settle(plan.ledger);
      onDone();
    });
  };

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <label className="field">
        <span>Plan name</span>
        <input className="input" name="name" required maxLength={60} />
      </label>
      <label className="field">
        <span>Your name or business</span>
        <input className="input" name="merchant" maxLength={60} autoComplete="organization" />
      </label>
      <label className="field">
        <span>What subscribers get</span>
        <input className="input" name="description" maxLength={280} />
      </label>
      <div className="grid grid-cols-[1fr_7rem] gap-3">
        <label className="field">
          <span>Price</span>
          <input className="input num" name="amount" required inputMode="decimal" placeholder="10.00" />
        </label>
        <label className="field">
          <span>Token</span>
          <select className="input" value={token} onChange={(e) => setToken(e.target.value)}>
            {deployment.tokens.map((t) => (
              <option key={t.contractId} value={t.contractId}>
                {t.code}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>How often</span>
        <select className="input" name="period" defaultValue={30 * DAY}>
          {PERIODS.map(([secs, label]) => (
            <option key={secs} value={secs}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="field">
          <span>Free trial, days</span>
          <input className="input num" name="trial" type="number" min={0} max={366} defaultValue={0} required />
        </label>
        <label className="field">
          <span>Grace time, days</span>
          <input className="input num" name="grace" type="number" min={0} max={366} defaultValue={3} required />
        </label>
      </div>
      <p className="text-sm text-muted">
        Grace time is how long a failed payment is retried before the subscription is cancelled. Price and timing are fixed
        once the plan exists.
      </p>
      <HoldingNotice token={token} />
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      <button className="btn btn-main" disabled={action.busy || (holding !== undefined && holding.state !== "ready")}>
        {action.busy ? "Creating the plan…" : "Create plan"}
      </button>
    </form>
  );
}
