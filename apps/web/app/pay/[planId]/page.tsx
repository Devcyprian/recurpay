import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/bits";
import { Checkout } from "./Checkout";

export const metadata: Metadata = { title: "Checkout" };

export default async function Page({ params }: { params: Promise<{ planId: string }> }) {
  const { planId } = await params;
  if (!/^[1-9]\d{0,14}$/.test(planId)) notFound();
  return (
    <div className="wrap max-w-[34rem]! py-8 sm:py-12">
      <Suspense fallback={<Skeleton />}>
        <Checkout planId={Number(planId)} />
      </Suspense>
    </div>
  );
}
