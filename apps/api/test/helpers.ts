import { Keypair, nativeToScVal, xdr, type rpc } from "@stellar/stellar-sdk";
import type { Config } from "../src/config.js";
import { openDb, prepareDb, type Db } from "../src/db.js";
import type { EventSource } from "../src/indexer.js";

export const DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://recurpay:recurpay@localhost:5432/recurpay_test";

export const merchantA = Keypair.random();
export const merchantB = Keypair.random();
export const alice = Keypair.random();
export const [A, B, ALICE] = [merchantA, merchantB, alice].map((k) => k.publicKey()) as [string, string, string];
export const TOKEN = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
export const PASSPHRASE = "Test SDF Network ; September 2015";

export const config: Config = {
  deployment: {
    network: "local",
    rpcUrl: "http://localhost:1/rpc",
    networkPassphrase: PASSPHRASE,
    friendbotUrl: "",
    explorerUrl: null,
    contractId: CONTRACT,
    deployedLedger: 1,
    tokens: [{ code: "USDC", contractId: TOKEN }],
    demo: { merchant: A, merchantName: "Shop A", plans: [{ id: 1, name: "=Plan, one", description: "" }] },
  },
  databaseUrl: DATABASE_URL,
  host: "127.0.0.1",
  port: 0,
  webOrigin: "http://localhost:3000",
  auth: Keypair.random(),
  keeper: Keypair.random(),
  role: "all",
  trustProxy: false,
  webhookAllowPrivate: true,
};

export async function freshDb(): Promise<Db> {
  const db = openDb(DATABASE_URL);
  await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
  await prepareDb(db, config.deployment);
  return db;
}

const u32 = (v: number) => nativeToScVal(v, { type: "u32" });
const u64 = (v: number) => nativeToScVal(BigInt(v), { type: "u64" });
const i128 = (v: bigint | number) => nativeToScVal(BigInt(v), { type: "i128" });
const addr = (v: string) => nativeToScVal(v, { type: "address" });

export const T0 = 1_800_000_000;
export const DAY = 86_400;
export const MONTH = 30 * DAY;
export const PRICE = 100_000_000n;

/** Builds raw RPC events the way the contract publishes them. */
export class Chain {
  events: rpc.Api.EventResponse[] = [];
  private ledger = 10;
  time = T0;

  private emit(name: string, id: number, merchant: string, data: Record<string, xdr.ScVal>, extra: xdr.ScVal[] = []) {
    this.ledger++;
    this.events.push({
      id: `${String(this.ledger).padStart(19, "0")}-0000000001`,
      type: "contract",
      ledger: this.ledger,
      ledgerClosedAt: new Date(this.time * 1000).toISOString(),
      txHash: this.ledger.toString(16).padStart(64, "0"),
      transactionIndex: 0,
      operationIndex: 0,
      topic: [xdr.ScVal.scvSymbol(name), u64(id), addr(merchant), ...extra],
      value: xdr.ScVal.scvMap(
        Object.entries(data)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
      ),
    } as unknown as rpc.Api.EventResponse);
    return this;
  }

  plan(id: number, merchant = A, amount = PRICE) {
    return this.emit("plan_created", id, merchant, {
      token: addr(TOKEN),
      amount: i128(amount),
      period_secs: u64(MONTH),
      trial_secs: u64(0),
      grace_secs: u64(3 * DAY),
    });
  }
  subscribed(id: number, planId: number, merchant = A, budget = PRICE * 12n, subscriber = ALICE) {
    return this.emit(
      "subscribed",
      id,
      merchant,
      {
        plan_id: u64(planId),
        token: addr(TOKEN),
        amount: i128(PRICE),
        period_secs: u64(MONTH),
        grace_secs: u64(3 * DAY),
        status: u32(1),
        budget_remaining: i128(budget),
        next_charge_at: u64(this.time),
        live_until: u32(5000),
      },
      [addr(subscriber)],
    );
  }
  charged(id: number, charges: number, merchant = A, budget = PRICE * 12n) {
    return this.emit("charged", id, merchant, {
      amount: i128(PRICE),
      budget_remaining: i128(budget - PRICE * BigInt(charges)),
      next_charge_at: u64(T0 + MONTH * charges),
      charges: u32(charges),
      total_charged: i128(PRICE * BigInt(charges)),
    });
  }
  failed(id: number, merchant = A) {
    return this.emit("charge_failed", id, merchant, {
      amount: i128(PRICE),
      reason: u32(1),
      past_due_since: u64(this.time),
    });
  }
  toppedUp(id: number, budget: bigint, merchant = A) {
    return this.emit("topped_up", id, merchant, { extra: i128(PRICE), budget_remaining: i128(budget), live_until: u32(9000) });
  }
  switched(id: number, to: number, merchant = A) {
    return this.emit("plan_switched", id, merchant, {
      old_plan_id: u64(1),
      new_plan_id: u64(to),
      amount: i128(PRICE * 2n),
      period_secs: u64(MONTH),
      grace_secs: u64(DAY),
      budget_remaining: i128(PRICE * 20n),
      live_until: u32(9000),
    });
  }
  refunded(id: number, amount: bigint, merchant = A) {
    return this.emit("refunded", id, merchant, { amount: i128(amount), total_refunded: i128(amount) });
  }
  cancelled(id: number, atPeriodEnd: boolean, merchant = A, reason = 0) {
    return this.emit("cancelled", id, merchant, {
      reason: u32(reason),
      at_period_end: nativeToScVal(atPeriodEnd),
      effective_at: u64(this.time),
    });
  }

  /** An RPC node that serves these events in pages. The cursor is an index. */
  source(options: { pageSize?: number; oldestLedger?: number; contract?: Partial<EventSource> } = {}): EventSource {
    const { pageSize = 1000, oldestLedger = 1, contract = {} } = options;
    const latest = () => this.ledger + 1;
    const health = async () => ({ oldestLedger, latestLedger: latest(), ledgerRetentionWindow: 1, status: "healthy" as const });
    return {
      getPlan: async () => Promise.reject(new Error("not expected")),
      getSubscription: async () => Promise.reject(new Error("not expected")),
      ...contract,
      server: {
        getHealth: health,
        getLatestLedger: async () => ({ sequence: latest(), closeTime: String(this.time) }) as never,
        getEvents: async (request) => {
          const from = request.cursor
            ? Number(request.cursor)
            : this.events.findIndex((e) => e.ledger >= request.startLedger!);
          const start = from === -1 ? this.events.length : from;
          const events = this.events.slice(start, start + pageSize);
          return {
            events,
            cursor: String(start + events.length),
            latestLedger: latest(),
            oldestLedger,
            latestLedgerCloseTime: String(this.time),
            oldestLedgerCloseTime: "0",
          };
        },
      },
    };
  }
}
