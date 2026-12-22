"use client";

import type { Signer } from "@recurpay/sdk";
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Dialog } from "@/components/Dialog";
import { Notice } from "@/components/Notice";
import { client, deployment } from "./config";
import { errorMessage } from "./format";

/**
 * Two ways to connect: any wallet the kit supports, or a throwaway key kept in
 * this browser so that visitors can try the app without installing anything.
 * The throwaway key only ever exists on test networks.
 */
type Saved = { kind: "test"; address: string } | { kind: "kit"; address: string; walletId: string };

interface WalletContext {
  /** Undefined until the browser has been checked for an earlier connection. */
  address: string | null | undefined;
  isTestWallet: boolean;
  sign: Signer;
  openConnect: () => void;
  disconnect: () => void;
}

const SAVED = "recurpay.wallet";
const TEST_KEY = "recurpay.test-key";
const listeners = new Set<() => void>();

const store = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  },
  read: () => localStorage.getItem(SAVED),
  write(value: Saved | null) {
    if (value) localStorage.setItem(SAVED, JSON.stringify(value));
    else localStorage.removeItem(SAVED);
    listeners.forEach((l) => l());
  },
};

async function loadKit(walletId?: string) {
  const [{ StellarWalletsKit }, { defaultModules }, { Networks }] = await Promise.all([
    import("@creit.tech/stellar-wallets-kit/sdk"),
    import("@creit.tech/stellar-wallets-kit/modules/utils"),
    import("@creit.tech/stellar-wallets-kit/types"),
  ]);
  StellarWalletsKit.init({
    modules: defaultModules(),
    network: deployment.network === "testnet" ? Networks.TESTNET : Networks.STANDALONE,
    selectedWalletId: walletId,
  });
  return StellarWalletsKit;
}

async function openTestWallet(): Promise<Saved> {
  const secret = localStorage.getItem(TEST_KEY);
  const key = secret ? Keypair.fromSecret(secret) : Keypair.random();
  const address = key.publicKey();
  const xlm = deployment.tokens.find((t) => t.code === "XLM")!;
  if ((await client.getHolding(address, xlm)).state === "unfunded") {
    const response = await fetch(`${deployment.friendbotUrl}?addr=${address}`);
    if (!response.ok) throw new Error("The test network could not fund a new wallet. Please try again in a minute.");
  }
  localStorage.setItem(TEST_KEY, key.secret());
  return { kind: "test", address };
}

const Context = createContext<WalletContext | null>(null);

export function useWallet(): WalletContext {
  const value = useContext(Context);
  if (!value) throw new Error("useWallet needs a WalletProvider");
  return value;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore<string | null | undefined>(store.subscribe, store.read, () => undefined);
  const saved = useMemo(() => (raw ? (JSON.parse(raw) as Saved) : (raw as null | undefined)), [raw]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"test" | "kit" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const connect = async (kind: "test" | "kit") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "test") {
        store.write(await openTestWallet());
      } else {
        const kit = await loadKit();
        // The kit shows its own window. Ours closes first, so there is never one on top of the other.
        setOpen(false);
        const { address } = await kit.authModal();
        store.write({ kind, address, walletId: kit.selectedModule.productId });
      }
      setOpen(false);
    } catch (e) {
      setOpen(true);
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const sign = useCallback<Signer>(
    async (xdr, opts) => {
      if (!saved) throw new Error("Connect a wallet first.");
      if (saved.kind === "test") {
        const secret = localStorage.getItem(TEST_KEY);
        if (!secret) throw new Error("The test wallet is no longer in this browser. Disconnect and create a new one.");
        const tx = TransactionBuilder.fromXDR(xdr, opts.networkPassphrase);
        tx.sign(Keypair.fromSecret(secret));
        return tx.toXDR();
      }
      const kit = await loadKit(saved.walletId);
      return (await kit.signTransaction(xdr, opts)).signedTxXdr;
    },
    [saved],
  );

  const value: WalletContext = {
    address: saved === undefined ? undefined : (saved?.address ?? null),
    isTestWallet: saved?.kind === "test",
    sign,
    openConnect: () => {
      setError(null);
      setOpen(true);
    },
    disconnect: () => {
      void fetch("/api/v1/auth/session", { method: "DELETE" }).catch(() => undefined);
      if (saved?.kind === "kit") void loadKit(saved.walletId).then((kit) => kit.disconnect());
      store.write(null);
    },
  };

  return (
    <Context value={value}>
      {children}
      <Dialog open={open} onClose={() => setOpen(false)} title="Connect a wallet">
        <p className="text-muted">RecurPay runs on a Stellar test network. No real money is involved.</p>
        {error && <Notice kind="bad">{error}</Notice>}
        <div className="grid gap-3">
          <button className="choice" disabled={busy !== null} onClick={() => connect("test")}>
            <strong>{busy === "test" ? "Setting up your test wallet…" : "Use a test wallet"}</strong>
            <span>Nothing to install. A throwaway key is kept in this browser and filled with test XLM.</span>
          </button>
          <button className="choice" disabled={busy !== null} onClick={() => connect("kit")}>
            <strong>{busy === "kit" ? "Opening the wallet list…" : "Use my own wallet"}</strong>
            <span>Freighter, xBull, Albedo, LOBSTR and others. Switch it to testnet first.</span>
          </button>
        </div>
      </Dialog>
    </Context>
  );
}
