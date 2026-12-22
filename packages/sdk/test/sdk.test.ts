import { nativeToScVal, xdr, type rpc } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { RecurPayClient, decodeEvent, formatAmount, fromHostError, isWalletAddress, parseAmount } from "../src/index.js";
import { signWebhook, verifyWebhook } from "../src/webhooks.js";

const MERCHANT = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

describe("amounts", () => {
  it.each([
    [0n, "0.00"],
    [1n, "0.0000001"],
    [125_000_000n, "12.50"],
    [-15_000_000n, "-1.50"],
    [90_071_992_547_409_930_000_001n, "9007199254740993.0000001"],
  ])("formats %s as %s", (amount, text) => {
    expect(formatAmount(amount)).toBe(text);
  });
  it("round-trips", () => {
    for (const text of ["12.50", "0.0000001", "9007199254740993.0000001"]) {
      expect(formatAmount(parseAmount(text))).toBe(text);
    }
  });
  it.each(["", "abc", "1,5", "-1", "1.", ".5", "1e3", "0.00000001"])("refuses %j", (text) => {
    expect(() => parseAmount(text)).toThrow();
  });
});

describe("addresses", () => {
  it("accepts accounts and contracts only", () => {
    expect(isWalletAddress(MERCHANT)).toBe(true);
    expect(isWalletAddress(TOKEN)).toBe(true);
    expect(isWalletAddress(MERCHANT.slice(0, -1) + "A")).toBe(false);
    expect(isWalletAddress("")).toBe(false);
  });
});

describe("errors", () => {
  it("names contract errors", () => {
    expect(fromHostError("HostError: Error(Contract, #9)\nEvent log...").code).toBe("AlreadySubscribed");
  });
  it("does not mistake a nested token error for ours", () => {
    const e = fromHostError("HostError: Error(Context, InvalidAction)\n ... Error(Contract, #9)");
    expect(e.code).toBe("Simulation");
  });
});

describe("events", () => {
  const make = (topic: xdr.ScVal[], data: Record<string, xdr.ScVal>) =>
    ({
      id: "0000000001-0000000001",
      type: "contract",
      ledger: 7,
      ledgerClosedAt: "2026-12-22T00:00:00Z",
      txHash: "ab",
      transactionIndex: 0,
      operationIndex: 0,
      topic,
      value: xdr.ScVal.scvMap(
        Object.entries(data).map(([k, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val })),
      ),
    }) as unknown as rpc.Api.EventResponse;
  const sym = (s: string) => xdr.ScVal.scvSymbol(s);
  const u64 = (n: number) => nativeToScVal(BigInt(n), { type: "u64" });
  const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
  const who = nativeToScVal(MERCHANT, { type: "address" });

  it("decodes a charge", () => {
    const e = decodeEvent(
      make([sym("charged"), u64(4), who], {
        amount: i128(50n),
        budget_remaining: i128(100n),
        charges: nativeToScVal(2, { type: "u32" }),
        next_charge_at: u64(99),
        total_charged: i128(150n),
      }),
    );
    expect(e).toMatchObject({
      type: "charged",
      subId: 4,
      merchant: MERCHANT,
      amount: 50n,
      budgetRemaining: 100n,
      nextChargeAt: 99,
      closedAt: 1797897600,
    });
  });
  it("ignores unknown events", () => {
    expect(decodeEvent(make([sym("other"), u64(1), who], {}))).toBeNull();
  });
});

describe("webhooks", () => {
  const body = JSON.stringify({ id: "1", type: "ping", created: 1, data: {} });
  it("accepts a fresh signature", async () => {
    const header = await signWebhook(body, "whsec_a", 1000);
    await expect(verifyWebhook(body, header, "whsec_a", { now: 1100 })).resolves.toMatchObject({ id: "1" });
  });
  it("refuses tampering, the wrong secret, old timestamps and junk", async () => {
    const header = await signWebhook(body, "whsec_a", 1000);
    await expect(verifyWebhook(body + " ", header, "whsec_a", { now: 1000 })).rejects.toThrow("match");
    await expect(verifyWebhook(body, header, "whsec_b", { now: 1000 })).rejects.toThrow("match");
    await expect(verifyWebhook(body, header.replace("t=1000", "t=1300"), "whsec_a", { now: 1300 })).rejects.toThrow("match");
    await expect(verifyWebhook(body, header, "whsec_a", { now: 1301 })).rejects.toThrow("old");
    await expect(verifyWebhook(body, "nope", "whsec_a")).rejects.toThrow("malformed");
    await expect(verifyWebhook(body, null, "whsec_a")).rejects.toThrow("malformed");
  });
});

describe("a busy node", () => {
  /** A node that turns away the first `refusals` simulations. */
  const client = (refusals: number, error: unknown = { code: -32004, message: "preflight queue full; retry later" }) => {
    const c = new RecurPayClient({ rpcUrl: "https://rpc.test", networkPassphrase: "test", contractId: TOKEN });
    vi.spyOn(c.server, "getLatestLedger").mockResolvedValue({ sequence: 1, closeTime: "1" } as never);
    const simulate = vi.spyOn(c.server, "simulateTransaction").mockImplementation(async () => {
      if (refusals-- > 0) throw error;
      return { result: { retval: xdr.ScVal.scvBool(true) } } as never;
    });
    return { simulate, isActive: () => c.isActive(MERCHANT, 1) };
  };
  it("is asked again until it answers", async () => {
    const { simulate, isActive } = client(2);
    await expect(isActive()).resolves.toBe(true);
    expect(simulate).toHaveBeenCalledTimes(3);
  });
  it("is given up on in the end, with a readable message", async () => {
    vi.useFakeTimers();
    const result = expect(client(99).isActive()).rejects.toThrow("very busy");
    await vi.runAllTimersAsync();
    await result;
    vi.useRealTimers();
  });
  it("does not hide other failures", async () => {
    const { simulate, isActive } = client(1, new Error("offline"));
    await expect(isActive()).rejects.toThrow("offline");
    expect(simulate).toHaveBeenCalledTimes(1);
  });
});
