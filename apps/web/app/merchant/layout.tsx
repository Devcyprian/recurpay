import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Gate } from "@/components/Gate";
import { Tabs } from "./Tabs";

export const metadata: Metadata = { title: "Merchant" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div className="wrap grid grid-cols-[minmax(0,1fr)] gap-6 py-8">
      <Tabs />
      <Gate purpose="Create a plan, share its link, and see who subscribes. Any Stellar wallet can be a merchant; there is nothing to apply for.">
        {children}
      </Gate>
    </div>
  );
}
