"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["/merchant", "Overview"],
  ["/merchant/plans", "Plans"],
  ["/merchant/subscribers", "Subscribers"],
  ["/merchant/payments", "Payments"],
  ["/merchant/developers", "Developers"],
] as const;

export function Tabs() {
  const path = usePathname();
  return (
    <nav aria-label="Merchant" className="-mx-5 flex gap-1 overflow-x-auto border-b border-line px-5">
      {TABS.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={path === href ? "page" : undefined}
          className="whitespace-nowrap border-b-2 border-transparent px-3 py-3 font-semibold text-muted hover:text-ink aria-[current=page]:border-ink aria-[current=page]:text-ink"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
