"use client";

import { useState } from "react";
import { Address, Empty, Skeleton, StatusTag } from "@/components/bits";
import { Dialog } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { Pager } from "@/components/Pager";
import { RefundDialog } from "@/components/RefundDialog";
import { Stubs } from "@/components/Stubs";
import { useApi, useSettle, type ApiSubscription, type Page } from "@/lib/api";
import { client } from "@/lib/config";
import { money, period, when } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useWallet } from "@/lib/wallet";

const LIMIT = 25;
const FILTERS = [
  ["", "All"],
  ["active", "Active"],
  ["trialing", "Free trial"],
  ["past_due", "Payment due"],
  ["cancelled", "Cancelled"],
] as const;

export default function Subscribers() {
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [cancelling, setCancelling] = useState<ApiSubscription | null>(null);
  const [refunding, setRefunding] = useState<number | null>(null);
  const { data, error } = useApi<Page<ApiSubscription>>(
    `/v1/subscriptions?limit=${LIMIT}&offset=${offset}${status && `&status=${status}`}`,
  );
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Subscribers</h1>
        <label className="flex items-center gap-3">
          <span className="font-semibold">Show</span>
          <select
            className="input"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setOffset(0);
            }}
          >
            {FILTERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <Notice kind="bad">{error.message}</Notice>
      ) : !data ? (
        <Skeleton />
      ) : !data.data.length ? (
        <Empty title={status ? "Nobody matches this filter" : "No subscribers yet"}>
          {status ? "Choose another status to see more." : "Share a plan's checkout link or QR code. New subscribers appear here within seconds."}
        </Empty>
      ) : (
        <ul className="panel divide-y divide-line">
          {data.data.map((s) => (
            <li key={s.id} className="grid items-center gap-x-6 gap-y-3 p-5 md:grid-cols-[1.3fr_1.2fr_auto]">
              <div className="grid gap-1">
                <div className="flex flex-wrap items-center gap-3">
                  <Address value={s.subscriber} />
                  <StatusTag status={s.status} ending={s.cancel_at_period_end} />
                </div>
                <span className="text-muted">
                  {s.plan_name}, {money(s.amount, s.token)} every {period(s.period_secs)}
                </span>
              </div>
              <div className="grid gap-1.5">
                {s.status !== "cancelled" && (
                  <Stubs size="sm" max={30} used={s.charges} left={Number(BigInt(s.budget_remaining) / BigInt(s.amount))} />
                )}
                <span className="text-sm text-muted">
                  {s.status === "cancelled"
                    ? `Ended ${s.cancelled_at ? when(s.cancelled_at) : ""}`
                    : `${s.cancel_at_period_end ? "Ends" : s.status === "past_due" ? "Was due" : "Next payment"} ${when(s.next_charge_at)}`}
                </span>
              </div>
              <div className="flex gap-2">
                {BigInt(s.total_charged) > BigInt(s.total_refunded) && (
                  <button className="btn" onClick={() => setRefunding(s.id)}>
                    Refund
                  </button>
                )}
                {s.status !== "cancelled" && (
                  <button className="btn btn-quiet" onClick={() => setCancelling(s)}>
                    Cancel
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && <Pager offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} />}
      <RefundDialog subId={refunding} onClose={() => setRefunding(null)} />
      <Dialog open={cancelling !== null} onClose={() => setCancelling(null)} title="Cancel this subscription?">
        {cancelling && <Cancel sub={cancelling} onDone={() => setCancelling(null)} />}
      </Dialog>
    </div>
  );
}

function Cancel({ sub, onDone }: { sub: ApiSubscription; onDone: () => void }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const go = () =>
    action.run(async () => {
      await settle((await client.merchantCancel(address!, sub.id, sign)).ledger);
      onDone();
    });
  return (
    <>
      <p>
        It ends now and no more payments are taken. The subscriber would have to subscribe again to come back. Refunds are
        separate, and still possible afterwards.
      </p>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      <button className="btn btn-bad justify-self-start" disabled={action.busy} onClick={go}>
        {action.busy ? "Cancelling…" : "Cancel subscription"}
      </button>
    </>
  );
}
