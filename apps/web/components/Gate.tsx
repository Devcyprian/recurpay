"use client";

import type { ReactNode } from "react";
import { useSession } from "@/lib/session";
import { useAction } from "@/lib/useAction";
import { useWallet } from "@/lib/wallet";
import { Empty, Skeleton } from "./bits";
import { Notice } from "./Notice";

/** Shows its children once a wallet is connected and signed in. */
export function Gate({ purpose, children }: { purpose: string; children: ReactNode }) {
  const wallet = useWallet();
  const session = useSession();
  const action = useAction();

  if (session.unavailable) return <Notice kind="bad">{session.unavailable.message}</Notice>;
  if (wallet.address === null) {
    return (
      <Empty title="Connect your wallet" action={<button className="btn btn-main" onClick={wallet.openConnect}>Connect wallet</button>}>
        {purpose}
      </Empty>
    );
  }
  if (session.isLoading) return <Skeleton />;
  if (!session.signedIn) {
    return (
      <Empty
        title="Sign in with your wallet"
        action={
          <>
            <button className="btn btn-main" disabled={action.busy} onClick={() => action.run(session.signIn)}>
              {action.busy ? "Waiting for your signature…" : "Sign in"}
            </button>
            {action.error && <Notice kind="bad">{action.error}</Notice>}
          </>
        }
      >
        You sign a message that proves this wallet is yours. It is never sent to the network and costs nothing.
      </Empty>
    );
  }
  return children;
}
