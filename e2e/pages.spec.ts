import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { connect, deployment, signIn } from "./helpers.js";

const demo = `/pay/${deployment.demo.plans[0]!.id}`;

async function check(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(0);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`)).toEqual([]);
}

test("a visitor without a wallet understands the page and can try the budgets", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("their own budget");
  await expect(page.getByRole("link", { name: "Subscribe with test money" })).toBeVisible();
  await expect(page.getByText("Testnet, unaudited.")).toBeVisible();

  const charge = page.getByRole("button", { name: "Charge the newspaper again" });
  for (let i = 0; i < 3; i++) await charge.click();
  await expect(page.getByText(/^Refused/)).toBeVisible();
  await page.getByRole("radio", { name: "One shared allowance" }).click();
  for (let i = 0; i < 3; i++) await charge.click();
  await expect(page.getByText(/1 payment meant for something else/)).toBeVisible();
});

for (const scheme of ["light", "dark"] as const) {
  for (const [device, viewport] of [
    ["phone", { width: 360, height: 740 }],
    ["desktop", { width: 1280, height: 900 }],
  ] as const) {
    test(`pages fit and are accessible on a ${device}, ${scheme}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, colorScheme: scheme, reducedMotion: "reduce" });
      const page = await context.newPage();
      for (const [path, ready] of [
        ["/", "Subscribe with test money"],
        [demo, "The most that can ever be taken"],
        ["/docs", "What the contract guarantees"],
        ["/me", "Connect your wallet"],
        ["/nothing-here", "There is no page here"],
      ] as const) {
        await page.goto(path);
        await expect(page.getByText(ready).first()).toBeVisible();
        await check(page);
      }
      if (scheme === "light") {
        await connect(page);
        await page.goto("/merchant");
        await signIn(page);
        await expect(page.getByText("Create your first plan")).toBeVisible();
        for (const path of ["/merchant/plans", "/merchant/subscribers", "/merchant/payments", "/merchant/developers"]) {
          await page.goto(path);
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await check(page);
        }
      }
      await context.close();
    });
  }
}

test("checkout works with the keyboard alone", async ({ page }) => {
  await page.goto(demo);
  const press = async (name: string | RegExp) => {
    const target = page.getByRole("button", { name }).last();
    await expect(target).toBeEnabled();
    for (let i = 0; i < 40 && !(await target.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press("Tab");
    }
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
  };
  await press("Connect wallet to subscribe");
  await press(/Use a test wallet/);
  await expect(page.getByRole("dialog")).toBeHidden();
  await press("One more");
  await press(/Subscribe and pay/);
  await expect(page.getByRole("heading", { name: "You are subscribed" })).toBeVisible();
});

test("a missing plan and a network failure are explained", async ({ page }) => {
  await page.goto("/pay/999999");
  await expect(page.getByText("This plan does not exist")).toBeVisible();
  await page.route(`${deployment.rpcUrl}**`, (route) => route.abort());
  await page.goto(demo);
  await expect(page.getByText("could not be loaded from the network")).toBeVisible();
  await page.unroute(`${deployment.rpcUrl}**`);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("The most that can ever be taken")).toBeVisible();
});

test("checkout still works while the API is down", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  await page.goto(demo);
  await expect(page.getByRole("heading", { name: deployment.demo.plans[0]!.name })).toBeVisible();
  await expect(page.getByTestId("maximum")).toHaveText("6.00 XLM");
});

test("the embedded button hears about the subscription", async ({ page }) => {
  // A shop on another origin that uses the button.
  const shop = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html" }).end(
      `<script src="http://localhost:3000/button.js"></script>
      <recurpay-button plan="${deployment.demo.plans[0]!.id}" base="http://localhost:3000">Join</recurpay-button>
      <p id="out"></p>
      <script>document.addEventListener("recurpay:subscribed", (e) => { out.textContent = "Subscription " + e.detail.subscriptionId })</script>`,
    );
  });
  await new Promise<void>((r) => shop.listen(0, "127.0.0.1", r));
  try {
    await page.goto(`http://127.0.0.1:${(shop.address() as AddressInfo).port}/`);
    const popupOpens = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Join" }).click();
    const popup = await popupOpens;
    await popup.getByRole("button", { name: "Connect wallet to subscribe" }).click();
    await popup.getByRole("button", { name: /Use a test wallet/ }).click();
    await popup.getByRole("button", { name: /Subscribe and pay/ }).click();
    await expect(popup.getByRole("heading", { name: "You are subscribed" })).toBeVisible();
    await expect(page.locator("#out")).toHaveText(/Subscription \d+/);
  } finally {
    shop.close();
  }
});
