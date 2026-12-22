"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useSWRConfig } from "swr";
import { Skeleton } from "@/components/bits";
import { CopyField } from "@/components/CopyField";
import { Notice } from "@/components/Notice";
import { Pager } from "@/components/Pager";
import { api, useApi, type Page } from "@/lib/api";
import { useAction } from "@/lib/useAction";

interface Endpoint {
  id: string;
  url: string;
}
interface Delivery {
  id: string;
  url: string;
  type: string;
  status: "pending" | "succeeded" | "failed";
  attempts: number;
  response_status: number | null;
  error: string | null;
  created_at: string;
  next_attempt_at: string;
  body: string;
}

const LIMIT = 20;
const time = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(iso));

export default function Developers() {
  return (
    <div className="grid gap-10">
      <Endpoints />
      <Deliveries />
      <section className="grid gap-3">
        <h2 className="text-xl">Build with it</h2>
        <p className="max-w-2xl text-muted">
          The <Link className="link" href="/docs">quick start</Link> covers the subscribe button, the SDK and checking webhook
          signatures. The HTTP API is described by an <a className="link" href="/api/openapi.json">OpenAPI document</a>.
        </p>
      </section>
    </div>
  );
}

function Endpoints() {
  const { data, error, mutate } = useApi<{ data: Endpoint[] }>("/v1/webhooks", 0);
  const { mutate: reload } = useSWRConfig();
  const [secret, setSecret] = useState<string | null>(null);
  const action = useAction();

  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    void action.run(async () => {
      const made = await api<{ secret: string }>("/v1/webhooks", { method: "POST", body: { url: new FormData(form).get("url") } });
      setSecret(made.secret);
      form.reset();
      await mutate();
    });
  };
  const test = (id: string) =>
    action.run(async () => {
      await api(`/v1/webhooks/${id}/test`, { method: "POST" });
      await reload((key) => String(key).includes("/deliveries"));
    });
  const remove = (id: string) =>
    action.run(async () => {
      await api(`/v1/webhooks/${id}`, { method: "DELETE" });
      await reload((key) => String(key).startsWith("/v1/webhooks"));
    });

  return (
    <section className="grid gap-4">
      <div>
        <h1 className="text-2xl">Webhooks</h1>
        <p className="max-w-2xl text-muted">
          We send a signed message to your server when someone subscribes, pays, fails to pay, cancels or is refunded.
        </p>
      </div>
      {secret && (
        <div className="panel grid gap-3 p-5">
          <Notice kind="ok">Endpoint added. Save this signing secret now; it is not shown again.</Notice>
          <CopyField label="Signing secret" value={secret} />
          <button className="btn justify-self-start" onClick={() => setSecret(null)}>
            I have saved it
          </button>
        </div>
      )}
      {error ? (
        <Notice kind="bad">{error.message}</Notice>
      ) : !data ? (
        <Skeleton rows={1} />
      ) : (
        data.data.length > 0 && (
          <ul className="panel divide-y divide-line">
            {data.data.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <span className="min-w-0 break-all font-semibold">{e.url}</span>
                <div className="flex gap-2">
                  <button className="btn" disabled={action.busy} onClick={() => test(e.id)}>
                    Send test
                  </button>
                  <button className="btn btn-quiet" disabled={action.busy} onClick={() => remove(e.id)} aria-label={`Remove ${e.url}`}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )
      )}
      <form className="flex flex-wrap items-end gap-3" onSubmit={add}>
        <label className="field min-w-0 flex-1 basis-72">
          <span>Endpoint URL</span>
          <input className="input" name="url" type="url" required maxLength={500} placeholder="https://example.com/webhooks/recurpay" />
        </label>
        <button className="btn btn-main" disabled={action.busy}>
          Add endpoint
        </button>
      </form>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
    </section>
  );
}

function Deliveries() {
  const [offset, setOffset] = useState(0);
  const { data, error, mutate } = useApi<Page<Delivery>>(`/v1/webhooks/deliveries?limit=${LIMIT}&offset=${offset}`, 3000);
  const action = useAction();
  const resend = (id: string) =>
    action.run(async () => {
      await api(`/v1/webhooks/deliveries/${id}/resend`, { method: "POST" });
      await mutate();
    });
  return (
    <section className="grid gap-4">
      <h2 className="text-xl">Delivery log</h2>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      {error ? (
        <Notice kind="bad">{error.message}</Notice>
      ) : !data ? (
        <Skeleton rows={2} />
      ) : data.data.length ? (
        <ul className="panel divide-y divide-line">
          {data.data.map((d) => (
            <li key={d.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <strong>{d.type}</strong>
                    <span className={`tag tag-${d.status}`}>{{ pending: "Waiting", succeeded: "Delivered", failed: "Gave up" }[d.status]}</span>
                  </div>
                  <span className="break-words text-sm text-muted">
                    {time(d.created_at)}, {d.attempts} {d.attempts === 1 ? "attempt" : "attempts"}
                    {d.error ? `. ${d.error}` : d.response_status ? `. Answered ${d.response_status}` : ""}
                    {d.status === "pending" && d.attempts > 0 && `. Next try ${time(d.next_attempt_at)}`}
                  </span>
                </div>
                <button className="btn" disabled={action.busy} onClick={() => resend(d.id)}>
                  Resend
                </button>
              </div>
              <details className="mt-2">
                <summary className="cursor-pointer text-sm text-muted">Show message</summary>
                <code className="code mt-2" tabIndex={0}>{JSON.stringify(JSON.parse(d.body), null, 2)}</code>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">Nothing sent yet. Add an endpoint and send a test.</p>
      )}
      {data && <Pager offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} />}
    </section>
  );
}
