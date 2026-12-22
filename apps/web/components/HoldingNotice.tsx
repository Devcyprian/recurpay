"use client";

import { USDC_FAUCET, client, deployment, tokenCode, tokenInfo } from "@/lib/config";
import { money } from "@/lib/format";
import { useAction } from "@/lib/useAction";
import { useHolding } from "@/lib/useHolding";
import { useWallet } from "@/lib/wallet";
import { Notice } from "./Notice";

/** Explains, and where possible fixes, a wallet that cannot pay or receive this token. */
export function HoldingNotice({ token, needed = 0n }: { token: string; needed?: bigint }) {
  const { address, sign } = useWallet();
  const { data, error, mutate } = useHolding(address, token);
  const action = useAction();
  const code = tokenCode(token);
  const info = tokenInfo(token);

  if (!address) return null;
  if (error) return <Notice kind="warn">Your balance could not be checked right now. You can still continue.</Notice>;
  if (!data) return null;

  const fund = () =>
    action.run(async () => {
      const response = await fetch(`${deployment.friendbotUrl}?addr=${address}`);
      if (!response.ok) throw new Error("The test network could not fund this account. Please try again in a minute.");
      await mutate();
    });
  const trust = () =>
    action.run(async () => {
      await client.addTrustline(address, info!, sign);
      await mutate();
    });

  const failed = action.error && <Notice kind="bad">{action.error}</Notice>;
  if (data.state === "unfunded") {
    return (
      <>
        <Notice kind="warn" action={<button type="button" className="btn" disabled={action.busy} onClick={fund}>{action.busy ? "Funding…" : "Fund with test XLM"}</button>}>
          This account is not on the test network yet.
        </Notice>
        {failed}
      </>
    );
  }
  if (data.state === "no_trustline") {
    return (
      <>
        <Notice kind="warn" action={<button type="button" className="btn" disabled={action.busy} onClick={trust}>{action.busy ? `Adding ${code}…` : `Add ${code}`}</button>}>
          Your wallet needs to be told to accept {code} first. This takes one signature.
        </Notice>
        {failed}
      </>
    );
  }
  if (data.balance < needed) {
    return (
      <Notice
        kind="warn"
        action={
          <div className="flex gap-2">
            {code === "USDC" && deployment.network === "testnet" && (
              <a className="btn" href={USDC_FAUCET} target="_blank" rel="noreferrer">
                Get test USDC
              </a>
            )}
            <button type="button" className="btn" onClick={() => mutate()}>
              Check again
            </button>
          </div>
        }
      >
        You have {money(data.balance, token)}, and the first payment is {money(needed, token)}.
      </Notice>
    );
  }
  return null;
}
