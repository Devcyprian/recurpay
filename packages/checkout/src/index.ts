/** What the checkout page reports once the subscription is confirmed on chain. */
export interface SubscribedDetail {
  planId: number;
  subscriptionId: number;
  subscriber: string;
  txHash: string;
}

export interface CheckoutOptions {
  /** Address of the RecurPay web app, such as https://pay.example.com */
  base: string;
  planId: number;
}

/** The checkout address for a plan. `opener` is the origin that may hear about the result. */
export function checkoutUrl({ base, planId }: CheckoutOptions, opener?: string): string {
  if (!Number.isSafeInteger(planId) || planId < 1) throw new Error("RecurPay: planId must be a positive whole number");
  const url = new URL(`/pay/${planId}`, base);
  if (opener) url.searchParams.set("opener", opener);
  return url.href;
}

/**
 * Open checkout in a popup. Resolves with the subscription, or null if the
 * window was closed first. Call it from a click handler, or browsers block it.
 *
 * The result comes from the visitor's browser. Before giving access, check it on
 * your server with a webhook or `RecurPayClient.isActive`.
 */
export function openCheckout(options: CheckoutOptions): Promise<SubscribedDetail | null> {
  const url = checkoutUrl(options, window.location.origin);
  const trusted = new URL(url).origin;
  const popup = window.open(url, "recurpay-checkout", "popup,width=480,height=820");
  if (!popup) return Promise.reject(new Error("RecurPay: the browser blocked the checkout window"));
  return new Promise((resolve) => {
    const finish = (detail: SubscribedDetail | null) => {
      window.removeEventListener("message", onMessage);
      clearInterval(timer);
      resolve(detail);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== trusted || event.source !== popup) return;
      const data = event.data as { type?: string; detail?: SubscribedDetail } | null;
      if (data?.type === "recurpay:subscribed" && data.detail) finish(data.detail);
    };
    const timer = setInterval(() => popup.closed && finish(null), 500);
    window.addEventListener("message", onMessage);
  });
}

const STYLE = `
  :host { display: inline-block }
  button {
    font: 600 1rem/1.2 system-ui, sans-serif; cursor: pointer; border: 0; border-radius: 10px;
    padding: .8em 1.3em; color: var(--recurpay-text, #1b1f3b); background: var(--recurpay-background, #ffd84d);
  }
  button:hover { filter: brightness(.96) }
  button:focus-visible { outline: 3px solid var(--recurpay-focus, #3d5afe); outline-offset: 2px }
  button[disabled] { opacity: .6; cursor: default }`;

/**
 * `<recurpay-button plan="1" base="https://pay.example.com">Subscribe</recurpay-button>`
 * Fires `recurpay:subscribed` with a `SubscribedDetail`, or `recurpay:error`.
 */
export function defineButton(name = "recurpay-button"): void {
  if (customElements.get(name)) return;
  customElements.define(
    name,
    class extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        const root = this.attachShadow({ mode: "open" });
        root.innerHTML = `<style>${STYLE}</style><button type="button"><slot>Subscribe</slot></button>`;
        const button = root.querySelector("button")!;
        button.addEventListener("click", () => {
          button.disabled = true;
          this.open()
            .then((detail) => detail && this.emit("recurpay:subscribed", detail))
            .catch((error: unknown) => this.emit("recurpay:error", error))
            .finally(() => (button.disabled = false));
        });
      }
      private async open() {
        return openCheckout({ base: this.getAttribute("base") ?? "", planId: Number(this.getAttribute("plan")) });
      }
      private emit(type: string, detail: unknown) {
        this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
      }
    },
  );
}
