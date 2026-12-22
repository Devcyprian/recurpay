// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkoutUrl, defineButton, openCheckout } from "../src/index.js";

const base = "https://pay.example.com";
const detail = { planId: 7, subscriptionId: 3, subscriber: "G", txHash: "ab" };
let popup: { closed: boolean };

beforeEach(() => {
  popup = { closed: false };
  vi.spyOn(window, "open").mockReturnValue(popup as Window);
});
afterEach(() => vi.restoreAllMocks());

const say = (origin: string, source: unknown, data: unknown) => {
  const event = new MessageEvent("message", { origin, data });
  Object.defineProperty(event, "source", { value: source });
  window.dispatchEvent(event);
};

it("builds the checkout address", () => {
  expect(checkoutUrl({ base, planId: 7 })).toBe("https://pay.example.com/pay/7");
  expect(() => checkoutUrl({ base, planId: Number("x") })).toThrow("planId");
});

it("resolves only for a message from the checkout window and origin", async () => {
  let result: unknown;
  const done = openCheckout({ base, planId: 7 }).then((r) => (result = r));
  say("https://evil.example", popup, { type: "recurpay:subscribed", detail });
  say(base, {}, { type: "recurpay:subscribed", detail });
  say(base, popup, { type: "other", detail });
  await Promise.resolve();
  expect(result).toBeUndefined();
  say(base, popup, { type: "recurpay:subscribed", detail });
  await done;
  expect(result).toEqual(detail);
});

it("resolves with null when the window is closed", async () => {
  const done = openCheckout({ base, planId: 7 });
  popup.closed = true;
  expect(await done).toBeNull();
});

it("reports a blocked popup", async () => {
  vi.mocked(window.open).mockReturnValue(null);
  await expect(openCheckout({ base, planId: 7 })).rejects.toThrow("blocked");
});

it("the element fires an event with the subscription", async () => {
  defineButton();
  defineButton();
  document.body.innerHTML = `<recurpay-button plan="7" base="${base}">Join</recurpay-button>`;
  const element = document.querySelector("recurpay-button")!;
  const heard = new Promise((r) => element.addEventListener("recurpay:subscribed", (e) => r((e as CustomEvent).detail)));
  element.shadowRoot!.querySelector("button")!.click();
  say(base, popup, { type: "recurpay:subscribed", detail });
  expect(await heard).toEqual(detail);
});
