# @recurpay/checkout

Subscribe button for [RecurPay](../../README.md). No dependencies. Testnet, unaudited.

Not on npm yet. Every RecurPay web app serves the script version at `/button.js`:

```html
<script src="https://your-app/button.js"></script>
<recurpay-button plan="1" base="https://your-app">Subscribe</recurpay-button>

<script>
  document.addEventListener("recurpay:subscribed", (event) => {
    console.log(event.detail); // { planId, subscriptionId, subscriber, txHash }
  });
</script>
```

Or open checkout from your own button. Call it straight from a click, or the browser blocks the window:

```ts
import { openCheckout } from "@recurpay/checkout";

const result = await openCheckout({ base: "https://your-app", planId: 1 }); // null if the window was closed
```

The result comes from the visitor's browser, so do not unlock anything because of it. Check on your server with a webhook or `RecurPayClient.isActive`.

Style the button with `--recurpay-background`, `--recurpay-text` and `--recurpay-focus`. If checkout cannot open, the element fires `recurpay:error`.
