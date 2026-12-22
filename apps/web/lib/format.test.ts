import { expect, it, vi } from "vitest";

const XLM = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
vi.stubEnv(
  "NEXT_PUBLIC_DEPLOYMENT",
  JSON.stringify({ rpcUrl: "http://localhost:8000", contractId: XLM, tokens: [{ code: "XLM", contractId: XLM }] }),
);
const { duration, errorMessage, money, period, shortAddress, statusLabel } = await import("./format");

it("writes durations in the largest unit that fits", () => {
  expect([0, 1, 60, 90, 3600, 86_400, 2_592_000].map(duration)).toEqual([
    "none",
    "1 second",
    "1 minute",
    "90 seconds",
    "1 hour",
    "1 day",
    "30 days",
  ]);
  expect(period(3600)).toBe("hour");
  expect(period(2_592_000)).toBe("30 days");
});

it("writes money without losing a digit", () => {
  expect(money(12_345_678_900_000_001n, XLM)).toBe("1,234,567,890.0000001 XLM");
  expect(money("5000000", XLM)).toBe("0.50 XLM");
  expect(money(1n, "C-UNLISTED")).toMatch(/unknown token$/);
});

it("shortens addresses and labels states", () => {
  expect(shortAddress(XLM)).toBe("CDLZF…GCYSC");
  expect(statusLabel("past_due")).toBe("Payment due");
  expect(statusLabel("active", true)).toBe("Ending");
  expect(statusLabel("cancelled", true)).toBe("Cancelled");
});

it("finds a message in whatever a wallet throws", () => {
  expect(errorMessage(new Error("a"))).toBe("a");
  expect(errorMessage({ message: "b" })).toBe("b");
  expect(errorMessage("c")).toMatch(/try again/);
});
