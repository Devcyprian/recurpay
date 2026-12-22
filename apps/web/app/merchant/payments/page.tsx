"use client";

import { useState } from "react";
import { Empty, Skeleton } from "@/components/bits";
import { Notice } from "@/components/Notice";
import { Pager } from "@/components/Pager";
import { Payments } from "@/components/Payments";
import { RefundDialog } from "@/components/RefundDialog";
import { useApi, type ApiPayment, type Page } from "@/lib/api";

const LIMIT = 50;

export default function PaymentsPage() {
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [refunding, setRefunding] = useState<ApiPayment | null>(null);
  const { data, error } = useApi<Page<ApiPayment>>(`/v1/charges?limit=${LIMIT}&offset=${offset}${status && `&status=${status}`}`);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl">Payments</h1>
        <div className="flex flex-wrap items-center gap-3">
          <label>
            <span className="sr-only">Show</span>
            <select
              className="input"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">Everything</option>
              <option value="succeeded">Payments and refunds</option>
              <option value="failed">Failed only</option>
            </select>
          </label>
          <a className="btn" href="/api/v1/charges.csv" download>
            Export CSV
          </a>
        </div>
      </div>
      {error ? (
        <Notice kind="bad">{error.message}</Notice>
      ) : !data ? (
        <Skeleton />
      ) : data.data.length ? (
        <div className="panel overflow-hidden">
          <Payments
            rows={data.data}
            showSubscriber
            action={(p) =>
              p.kind === "charge" && p.status === "succeeded" ? (
                <button className="btn" onClick={() => setRefunding(p)}>
                  Refund
                </button>
              ) : null
            }
          />
        </div>
      ) : (
        <Empty title="No payments to show">Payments, failed attempts and refunds are listed here as they happen on chain.</Empty>
      )}
      {data && <Pager offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} />}
      <RefundDialog subId={refunding?.subscription_id ?? null} suggested={refunding?.amount} onClose={() => setRefunding(null)} />
    </div>
  );
}
