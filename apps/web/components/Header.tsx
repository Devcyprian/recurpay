"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { shortAddress } from "@/lib/format";
import { useWallet } from "@/lib/wallet";

const LINKS = [
  ["/me", "My subscriptions"],
  ["/merchant", "Merchants"],
  ["/docs", "Docs"],
] as const;

export function Header() {
  const path = usePathname();
  const wallet = useWallet();
  return (
    <header className="border-b border-line bg-surface">
      <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
        <Link href="/" className="wordmark">
          <span aria-hidden className="wordmark-stubs">
            <i />
            <i />
            <i />
          </span>
          RecurPay
        </Link>
        <nav aria-label="Main" className="order-last flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className="nav-link" aria-current={(path === href || path.startsWith(`${href}/`)) ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {wallet.address ? (
            <>
              <span className="mono text-sm" title={wallet.address}>
                {wallet.isTestWallet && <span className="mr-2 hidden text-muted sm:inline">Test wallet</span>}
                {shortAddress(wallet.address)}
              </span>
              <button className="btn btn-quiet" onClick={wallet.disconnect}>
                Disconnect
              </button>
            </>
          ) : (
            <button className="btn" onClick={wallet.openConnect} disabled={wallet.address === undefined}>
              Connect wallet
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
