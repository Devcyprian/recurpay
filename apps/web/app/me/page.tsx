import type { Metadata } from "next";
import { Portal } from "./Portal";

export const metadata: Metadata = { title: "My subscriptions" };

export default function Page() {
  return (
    <div className="wrap grid gap-6 py-8 sm:py-12">
      <h1 className="text-4xl">My subscriptions</h1>
      <Portal />
    </div>
  );
}
