import type { ReactNode } from "react";
import { explorer } from "@/lib/config";
import { shortAddress, statusLabel } from "@/lib/format";

export function StatusTag({ status, ending }: { status: string; ending?: boolean }) {
  return <span className={`tag tag-${ending && status !== "cancelled" ? "ending" : status}`}>{statusLabel(status, ending)}</span>;
}

export function Address({ value, kind = "account" }: { value: string; kind?: "account" | "contract" }) {
  const href = explorer(value.startsWith("C") ? "contract" : kind, value);
  const text = <span title={value}>{shortAddress(value)}</span>;
  return href ? (
    <a className="mono link" href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  ) : (
    <span className="mono">{text}</span>
  );
}

export function TxLink({ hash, children = "View transaction" }: { hash: string; children?: ReactNode }) {
  const href = explorer("tx", hash);
  return href ? (
    <a className="link" href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ) : (
    <span className="mono" title={hash}>
      {hash.slice(0, 10)}…
    </span>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton h-16" />
      ))}
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h2 className="text-lg">{title}</h2>
      <p className="max-w-md text-muted">{children}</p>
      {action}
    </div>
  );
}
