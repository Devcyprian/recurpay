import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import type { Keypair } from "@stellar/stellar-sdk";
import { verifyWebhook, type WebhookEvent } from "@recurpay/sdk/webhooks";
import { advance, chain, connect, revokeAllowance, sendUsdc, signIn, usdc } from "./helpers.js";

const HOUR = 3600;

test.describe.configure({ mode: "serial" });

let merchantContext: BrowserContext;
let subscriberContext: BrowserContext;
let merchant: Page;
let subscriber: Page;
let wallet: Keypair;
let checkoutPath: string;
let receiver: Server;
let secret: string;
const received: { body: string; signature: string }[] = [];

test.beforeAll(async ({ browser }) => {
  merchantContext = await browser.newContext();
  subscriberContext = await browser.newContext();
  merchant = await merchantContext.newPage();
  subscriber = await subscriberContext.newPage();
  receiver = createServer((request, response) => {
    let body = "";
    request.on("data", (d) => (body += d));
    request.on("end", () => {
      received.push({ body, signature: String(request.headers["recurpay-signature"]) });
      response.end();
    });
  });
  await new Promise<void>((r) => receiver.listen(0, "127.0.0.1", r));
});
test.afterAll(async () => {
  receiver.close();
  await merchantContext.close();
  await subscriberContext.close();
});

const book = () => subscriber.getByRole("article", { name: "Gold" });

test("a merchant creates a plan and shares it", async () => {
  await merchant.goto("/merchant");
  await connect(merchant);
  await signIn(merchant);
  await merchant.getByRole("link", { name: "Create a plan" }).click();
  await merchant.getByRole("button", { name: "Create a plan" }).click();

  const dialog = merchant.getByRole("dialog", { name: "Create a plan" });
  await dialog.getByLabel("Plan name").fill("Gold");
  await dialog.getByLabel("Your name or business").fill("Test Shop");
  await dialog.getByLabel("Price").fill("10.50");
  await dialog.getByLabel("How often").selectOption({ label: "Every hour (for testing)" });
  await dialog.getByLabel("Grace time, days").fill("1");
  await dialog.getByRole("button", { name: "Add USDC" }).click();
  await expect(dialog.getByRole("button", { name: "Add USDC" })).toBeHidden();
  await dialog.getByRole("button", { name: "Create plan" }).click();
  await expect(dialog).toBeHidden();

  await merchant.getByRole("button", { name: "Share" }).click();
  await expect(merchant.getByRole("img", { name: /QR code/ })).toBeVisible();
  const link = await merchant.getByLabel("Checkout link").inputValue();
  checkoutPath = new URL(link).pathname;
  await merchant.keyboard.press("Escape");
});

test("the merchant adds a webhook and tests it", async () => {
  await merchant.getByRole("link", { name: "Developers" }).click();
  const { port } = receiver.address() as AddressInfo;
  await merchant.getByLabel("Endpoint URL").fill(`http://127.0.0.1:${port}/hook`);
  await merchant.getByRole("button", { name: "Add endpoint" }).click();
  secret = await merchant.getByLabel("Signing secret").inputValue();
  await merchant.getByRole("button", { name: "I have saved it" }).click();
  await merchant.getByRole("button", { name: "Send test" }).click();
  await expect(merchant.getByText("Delivered")).toBeVisible();
  expect((await verifyWebhook(received[0]!.body, received[0]!.signature, secret)).type).toBe("ping");
  await merchant.getByRole("button", { name: "Resend" }).click();
  await expect.poll(() => received.length).toBe(2);
});

test("a subscriber fixes the trustline and balance, then pays with one signature", async () => {
  await subscriber.goto(checkoutPath);
  await expect(subscriber.getByRole("heading", { name: "Gold" })).toBeVisible();
  wallet = await connect(subscriber);
  const pay = subscriber.getByRole("button", { name: "Subscribe and pay 10.50 USDC" });
  await expect(subscriber.getByText("needs to be told to accept USDC")).toBeVisible();
  await expect(pay).toBeDisabled();
  await subscriber.getByRole("button", { name: "Add USDC" }).click();
  await expect(subscriber.getByText("You have 0.00 USDC")).toBeVisible();
  await expect(pay).toBeDisabled();
  await sendUsdc(wallet.publicKey(), "200");
  await subscriber.getByRole("button", { name: "Check again" }).click();

  await subscriber.getByLabel("How many payments do you want to allow?").fill("3");
  await expect(subscriber.getByTestId("due-today")).toHaveText("10.50 USDC");
  await expect(subscriber.getByTestId("maximum")).toHaveText("31.50 USDC");
  await pay.click();
  await expect(subscriber.getByRole("heading", { name: "You are subscribed" })).toBeVisible();
  expect(await chain.getAllowance(wallet.publicKey(), usdc.contractId)).toBe(210_000_000n);
});

test("the keeper takes the next payment when it is due, once", async () => {
  await subscriber.getByRole("link", { name: "See my subscriptions" }).click();
  await signIn(subscriber);
  await expect(book().getByRole("img")).toHaveAccessibleName("2 payments left, 1 taken");
  advance(HOUR);
  await expect(book().getByRole("img")).toHaveAccessibleName("1 payment left, 2 taken");
});

test("a revoked allowance leads to payment due, and adding payments recovers it", async () => {
  await revokeAllowance(wallet);
  advance(HOUR);
  await expect(book().getByText("Payment due", { exact: true })).toBeVisible();
  await expect(book().getByText(/allowance ran out or was revoked/)).toBeVisible();
  await merchant.getByRole("link", { name: "Overview" }).click();
  await expect(merchant.getByText(/Cancels on/)).toBeVisible();

  await book().getByRole("button", { name: "Add payments" }).click();
  await subscriber.getByRole("dialog").getByRole("button", { name: "Add 31.50 USDC" }).click();
  await expect(subscriber.getByRole("dialog")).toBeHidden();
  await expect(book().getByText("Active", { exact: true })).toBeVisible();
  await expect(book().getByRole("img")).toHaveAccessibleName("3 payments left, 3 taken");
  await book().getByRole("button", { name: "Show history" }).click();
  await expect(book().getByText("Failed payment").first()).toBeVisible();
});

test("the merchant sees real figures, refunds a payment and exports CSV", async () => {
  await merchant.getByRole("link", { name: "Payments", exact: true }).click();
  await merchant.getByRole("button", { name: "Refund" }).first().click();
  const dialog = merchant.getByRole("dialog", { name: "Refund" });
  await dialog.getByLabel("Amount in USDC").fill("100");
  await dialog.getByRole("button", { name: "Send refund" }).click();
  await expect(dialog.getByRole("alert")).toContainText("at most 31.50 USDC");
  await dialog.getByLabel("Amount in USDC").fill("0.50");
  await dialog.getByRole("button", { name: "Send refund" }).click();
  await expect(dialog).toBeHidden();
  await expect(merchant.getByRole("cell", { name: "−0.50 USDC" })).toBeVisible();

  const download = merchant.waitForEvent("download");
  await merchant.getByRole("link", { name: "Export CSV" }).click();
  expect((await download).suggestedFilename()).toBe("recurpay-payments.csv");

  await merchant.getByRole("link", { name: "Overview" }).click();
  await expect(merchant.getByText("31.00 USDC")).toBeVisible();
  // 10.50 an hour over an average month of 730.5 hours.
  await expect(merchant.getByText("7,670.25 USDC")).toBeVisible();
});

test("cancelling releases the allowance", async () => {
  await book().getByRole("button", { name: "Cancel" }).click();
  const dialog = subscriber.getByRole("dialog");
  await dialog.getByRole("radio", { name: /Now/ }).click();
  await dialog.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(subscriber.getByRole("heading", { name: "Ended" })).toBeVisible();
  await expect(book().getByText("Cancelled", { exact: true })).toBeVisible();
  expect(await chain.getAllowance(wallet.publicKey(), usdc.contractId)).toBe(0n);
});

test("a merchant's cancellation leaves an allowance the subscriber can release", async () => {
  await subscriber.goto(checkoutPath);
  await subscriber.getByLabel("How many payments do you want to allow?").fill("2");
  await subscriber.getByRole("button", { name: /Subscribe and pay/ }).click();
  await expect(subscriber.getByRole("heading", { name: "You are subscribed" })).toBeVisible();
  await merchant.getByRole("link", { name: "Subscribers" }).click();
  await merchant.getByRole("button", { name: "Cancel" }).click();
  await merchant.getByRole("dialog").getByRole("button", { name: "Cancel subscription" }).click();
  await expect(merchant.getByRole("dialog")).toBeHidden();

  await subscriber.getByRole("link", { name: "See my subscriptions" }).click();
  await subscriber.getByRole("button", { name: "Release unused allowance" }).click();
  await expect(subscriber.getByRole("button", { name: /Releas/ })).toBeHidden();
  expect(await chain.getAllowance(wallet.publicKey(), usdc.contractId)).toBe(0n);
});

test("a paused plan takes no new subscribers", async () => {
  await merchant.getByRole("link", { name: "Plans" }).click();
  await merchant.getByRole("button", { name: "Pause new sign-ups" }).click();
  await expect(merchant.getByText("Paused", { exact: true })).toBeVisible();
  await subscriber.goto(checkoutPath);
  await expect(subscriber.getByText("closed to new subscribers")).toBeVisible();
  await expect(subscriber.getByRole("button", { name: /Subscribe and pay/ })).toBeDisabled();
});

test("every step reached the merchant's webhook, signed", async () => {
  const events: WebhookEvent[] = await Promise.all(received.map((r) => verifyWebhook(r.body, r.signature, secret)));
  const count = (type: string) => events.filter((e) => e.type === type).length;
  await expect.poll(() => received.length).toBeGreaterThanOrEqual(11);
  expect(count("subscription.created")).toBe(2);
  expect(count("charge.succeeded")).toBe(4);
  expect(count("charge.failed")).toBe(1);
  expect(count("refund.created")).toBe(1);
  expect(count("subscription.cancelled")).toBe(2);
});
