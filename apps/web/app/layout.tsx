import "@fontsource-variable/schibsted-grotesk";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/Header";
import { explorer, deployment } from "@/lib/config";
import { WalletProvider } from "@/lib/wallet";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "RecurPay: subscriptions with a budget each", template: "%s · RecurPay" },
  description: "Take recurring USDC payments on Stellar. Each subscription can only ever spend its own budget. Testnet, unaudited.",
};

export default function Layout({ children }: { children: ReactNode }) {
  const contract = explorer("contract", deployment.contractId);
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:p-3">
          Skip to content
        </a>
        <WalletProvider>
          <Header />
          <main id="main" className="flex-1">
            {children}
          </main>
        </WalletProvider>
        <footer className="border-t border-line py-6 text-muted">
          <div className="wrap flex flex-wrap justify-between gap-3">
            <p>
              <strong className="text-ink">Testnet, unaudited.</strong> Do not use with real money.
            </p>
            {contract && (
              <a className="link" href={contract} target="_blank" rel="noreferrer">
                See the contract on Stellar Expert
              </a>
            )}
          </div>
        </footer>
      </body>
    </html>
  );
}
