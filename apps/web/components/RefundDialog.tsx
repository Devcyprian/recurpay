"use client";

import { formatAmount, parseAmount } from "@recurpay/sdk";
import { useState } from "react";
import useSWR from "swr";
import { useSettle } from "@/lib/api";
import { client, tokenCode } from "@/lib/config";
import { money } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useWallet } from "@/lib/wallet";
import { Skeleton } from "./bits";
import { Dialog } from "./Dialog";
import { Notice } from "./Notice";

/** `suggested` prefills one payment's amount. The cap is read from the contract. */
export function RefundDialog({ subId, suggested, onClose }: { subId: number | null; suggested?: string; onClose: () => void }) {
  return (
    <Dialog open={subId !== null} onClose={onClose} title="Refund">
      {subId !== null && <Body subId={subId} suggested={suggested} onClose={onClose} />}
    </Dialog>
  );
}

function Body({ subId, suggested, onClose }: { subId: number; suggested?: string; onClose: () => void }) {
  const { address, sign } = useWallet();
  const settle = useSettle();
  const action = useAction();
  const { data: sub, error } = useSWR(["sub", subId], () => client.getSubscription(subId));
  const [text, setText] = useState<string | null>(null);
  if (error) return <Notice kind="bad">The subscription could not be loaded. Close this and try again.</Notice>;
  if (!sub) return <Skeleton rows={2} />;

  const most = sub.totalCharged - sub.totalRefunded;
  if (most === 0n) return <p>Everything this subscriber paid has already been refunded.</p>;
  const start = suggested && BigInt(suggested) < most ? BigInt(suggested) : most;
  const value = text ?? formatAmount(start);
  const refund = () =>
    action.run(async () => {
      const amount = parseAmount(value);
      if (amount > most) throw new Error(`You can refund at most ${money(most, sub.token)}.`);
      const { ledger } = await client.refund(address!, subId, amount, sign);
      await settle(ledger);
      onClose();
    });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void refund();
      }}
    >
      <label className="field">
        <span>Amount in {tokenCode(sub.token)}</span>
        <input className="input num" inputMode="decimal" value={value} onChange={(e) => setText(e.target.value)} />
        <small>At most {money(most, sub.token)}. It goes from your wallet straight to the subscriber.</small>
      </label>
      {action.error && <Notice kind="bad">{action.error}</Notice>}
      <button className="btn btn-main justify-self-start" disabled={action.busy}>
        {action.busy ? "Refunding…" : "Send refund"}
      </button>
    </form>
  );
}
