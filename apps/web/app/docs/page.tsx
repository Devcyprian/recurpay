import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { deployment } from "@/lib/config";

export const metadata: Metadata = { title: "Quick start" };

const EVENTS = [
  ["subscription.created", "Someone subscribed."],
  ["charge.succeeded", "A payment went through."],
  ["charge.failed", "A payment failed. It is retried until the plan's grace time ends."],
  ["subscription.cancelled", "A subscription ended, for any reason."],
  ["refund.created", "You sent a refund."],
] as const;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="grid scroll-mt-6 grid-cols-[minmax(0,1fr)] gap-4">
      <h2 className="text-2xl">{title}</h2>
      {children}
    </section>
  );
}
const Code = ({ children }: { children: string }) => (
  <code className="code" tabIndex={0}>
    {children}
  </code>
);

export default function Docs() {
  return (
    <div className="wrap grid max-w-[48rem]! grid-cols-[minmax(0,1fr)] gap-12 py-10">
      <div className="grid gap-3">
        <h1 className="text-4xl">Quick start</h1>
        <p className="text-lg text-muted">
          From an empty plan list to a working subscription, with test money. RecurPay runs on testnet and has not been
          audited.
        </p>
      </div>

      <Section id="plan" title="1. Create a plan">
        <p>
          Open <Link className="link" href="/merchant/plans">Plans</Link>, connect a wallet and set a price. You get a
          checkout link and a QR code. That link is already enough to take payments.
        </p>
      </Section>

      <Section id="button" title="2. Add a button">
        <p>
          The button opens checkout in its own window. Replace <code>your-app</code> with the address of this site and{" "}
          <code>1</code> with your plan&apos;s number.
        </p>
        <Code>{`<script src="https://your-app/button.js"></script>

<recurpay-button plan="1" base="https://your-app">Subscribe</recurpay-button>

<script>
  document.addEventListener("recurpay:subscribed", (event) => {
    console.log("Subscription", event.detail.subscriptionId);
  });
</script>`}</Code>
        <p>
          That event comes from the visitor&apos;s browser, so use it to update the page, not to unlock anything. Give access
          after your server has checked, as below.
        </p>
      </Section>

      <Section id="access" title="3. Check who has access">
        <p>Ask the contract directly. It answers by date, so it is right even if a payment is about to be taken.</p>
        <Code>{`import { RecurPayClient } from "@recurpay/sdk";

const recurpay = new RecurPayClient({
  rpcUrl: "${deployment.rpcUrl}",
  networkPassphrase: "${deployment.networkPassphrase}",
  contractId: "${deployment.contractId}",
});

await recurpay.isActive(walletAddress, planId); // true or false`}</Code>
        <p>
          The SDK is in <code>packages/sdk</code> of the repository. Build it there until it is on npm.
        </p>
      </Section>

      <Section id="webhooks" title="4. Listen for webhooks">
        <p>
          Add an endpoint under <Link className="link" href="/merchant/developers">Developers</Link>. Each message is signed
          with HMAC-SHA256 over the timestamp and the body. Check it with the raw body, before parsing.
        </p>
        <Code>{`import { verifyWebhook } from "@recurpay/sdk/webhooks";

app.post("/webhooks/recurpay", express.raw({ type: "*/*" }), async (req, res) => {
  try {
    const event = await verifyWebhook(
      req.body.toString("utf8"),
      req.headers["recurpay-signature"],
      process.env.RECURPAY_WEBHOOK_SECRET,
    );
    // The same event.id can arrive twice. Skip ids you have handled.
    res.sendStatus(200);
  } catch {
    res.sendStatus(400);
  }
});`}</Code>
        <div className="panel overflow-x-auto" role="region" aria-label="Webhook events" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">When</th>
              </tr>
            </thead>
            <tbody>
              {EVENTS.map(([name, text]) => (
                <tr key={name}>
                  <td>
                    <code>{name}</code>
                  </td>
                  <td>{text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Any answer other than 2xx counts as a failure. We try again after 1, 5 and 30 minutes, then 2, 6 and 12 hours. You
          can resend any message from the delivery log.
        </p>
      </Section>

      <Section id="rules" title="What the contract guarantees">
        <ul className="grid list-disc gap-2 pl-5">
          <li>A subscription never takes more than its own budget, whatever the wallet&apos;s allowance is.</li>
          <li>It takes at most one payment per period, and only once the payment is due.</li>
          <li>If a whole period went by unpaid, billing restarts from the late payment. Missed periods are not billed.</li>
          <li>Price, period and token never change after someone subscribes, unless they switch plan themselves.</li>
          <li>Cancelling releases the unused allowance in the same transaction.</li>
        </ul>
      </Section>

      <Section id="limits" title="Good to know">
        <ul className="grid list-disc gap-2 pl-5">
          <li>
            Stellar limits how long an allowance can last, to about six months. Longer subscriptions need to be extended by the
            subscriber along the way, and the portal says when.
          </li>
          <li>The subscriber needs the money in the wallet on the day. A budget is a limit, not a deposit.</li>
          <li>Signing in to the dashboard needs a classic account (G…). Contract wallets can subscribe through the SDK.</li>
        </ul>
      </Section>
    </div>
  );
}
