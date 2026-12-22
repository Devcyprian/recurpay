import Link from "next/link";
import { BudgetDemo } from "@/components/BudgetDemo";
import { DemoPlan } from "@/components/DemoPlan";

const PROMISES = [
  ["One signature", "Subscribing sets the allowance, stores the budget and takes the first payment in a single approval."],
  ["The price is locked", "A merchant can never raise the price of a subscription you already have. The contract has no way to do it."],
  ["No catch-up bills", "If payments were missed, billing restarts from today. You are never charged in one go for time gone by."],
  ["Nobody holds your money", "Payments go straight from subscriber to merchant. The contract has no admin and cannot be upgraded."],
] as const;

export default function Home() {
  return (
    <>
      <section className="wrap grid grid-cols-[minmax(0,1fr)] items-center gap-10 py-12 md:grid-cols-[1.05fr_1fr] md:py-20">
        <div className="grid gap-6">
          <h1 className="text-[clamp(2.4rem,6vw,4rem)] font-extrabold leading-[1.02] tracking-[-0.035em]">
            Subscriptions that can only spend their own budget
          </h1>
          <p className="max-w-[34rem] text-lg text-muted">
            RecurPay takes recurring USDC payments on Stellar. A wallet normally gives one allowance that all your
            subscriptions draw from. Here, each one gets its own booklet of payments, and when it runs out, it stops.
          </p>
          <div className="flex flex-wrap gap-3">
            <a href="#demo" className="btn btn-main">
              Try the live demo
            </a>
            <Link href="/merchant" className="btn">
              Take payments
            </Link>
          </div>
        </div>
        <BudgetDemo />
      </section>

      <section className="border-y border-line bg-surface">
        <dl className="wrap grid gap-x-12 gap-y-8 py-12 sm:grid-cols-2">
          {PROMISES.map(([title, text]) => (
            <div key={title} className="grid gap-1">
              <dt className="text-lg font-bold">{title}</dt>
              <dd className="text-muted">{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="demo" className="wrap grid scroll-mt-6 items-start gap-10 py-14 md:grid-cols-[1fr_1.05fr]">
        <div className="grid gap-4">
          <h2 className="text-3xl">A real plan you can join now</h2>
          <p className="text-muted">
            This one is on a Stellar test network, so the money is not real but everything else is. It renews every hour.
            Subscribe, come back later, and you will find the next payment already taken.
          </p>
          <p className="text-muted">
            Then open <Link href="/me" className="link">My subscriptions</Link> to see what is left in the budget, add to
            it, or cancel and get the unused allowance back.
          </p>
        </div>
        <DemoPlan />
      </section>

      <section className="border-t border-line bg-surface">
        <div className="wrap grid grid-cols-[minmax(0,1fr)] items-center gap-8 py-14 md:grid-cols-2">
          <div className="grid gap-4">
            <h2 className="text-3xl">Add it to your site</h2>
            <p className="text-muted">
              Paste two lines for a subscribe button, or use the TypeScript SDK. Signed webhooks tell your server about
              every payment, failure, cancellation and refund.
            </p>
            <Link href="/docs" className="btn justify-self-start">
              Read the quick start
            </Link>
          </div>
          <code className="code" tabIndex={0}>{`<script src="https://your-app/button.js"></script>
<recurpay-button plan="1" base="https://your-app">
  Subscribe
</recurpay-button>`}</code>
        </div>
      </section>
    </>
  );
}
