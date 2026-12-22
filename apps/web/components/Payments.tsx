"use client";

import type { ReactNode } from "react";
import type { ApiPayment } from "@/lib/api";
import { failureLabel, money, when } from "@/lib/format";
import { Address, StatusTag, TxLink } from "./bits";

const label = (p: ApiPayment) => (p.kind === "refund" ? "Refund" : p.status === "failed" ? "Failed payment" : "Payment");

/** Payments as a table on wide screens and as a list on phones. */
export function Payments({ rows, showSubscriber, action }: { rows: ApiPayment[]; showSubscriber?: boolean; action?: (p: ApiPayment) => ReactNode }) {
  const amount = (p: ApiPayment) => (
    <span className={`num font-semibold ${p.status === "failed" ? "text-muted line-through" : ""}`}>
      {p.kind === "refund" ? "−" : ""}
      {money(p.amount, p.token)}
    </span>
  );
  const what = (p: ApiPayment) => (
    <>
      {label(p)} {p.status === "failed" && <StatusTag status="failed" />}
      {p.reason && <span className="block text-sm text-muted">{failureLabel(p.reason)}</span>}
    </>
  );
  return (
    <>
      <div className="hidden overflow-x-auto md:block" role="region" aria-label="Payments" tabIndex={0}>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Type</th>
              {showSubscriber && <th scope="col">Plan</th>}
              {showSubscriber && <th scope="col">Subscriber</th>}
              <th scope="col" className="right">
                Amount
              </th>
              <th scope="col">Transaction</th>
              {action && (
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="num whitespace-nowrap">{when(p.created_at)}</td>
                <td>{what(p)}</td>
                {showSubscriber && <td>{p.plan_name}</td>}
                {showSubscriber && (
                  <td>
                    <Address value={p.subscriber} />
                  </td>
                )}
                <td className="right">{amount(p)}</td>
                <td>
                  <TxLink hash={p.tx_hash}>View</TxLink>
                </td>
                {action && <td className="right">{action(p)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((p) => (
          <li key={p.id} className="grid gap-1 px-4 py-3">
            <div className="flex justify-between gap-3">
              <div>{what(p)}</div>
              {amount(p)}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
              <span className="num">{when(p.created_at)}</span>
              {showSubscriber && <span>{p.plan_name}</span>}
              {showSubscriber && <Address value={p.subscriber} />}
              <TxLink hash={p.tx_hash} />
              {action?.(p)}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
