import type { ChargeOutcome } from "@recurpay/sdk";
import { afterAll, beforeEach, expect, it } from "vitest";
import { openDb, type Db } from "../src/db.js";
import { indexOnce } from "../src/indexer.js";
import { backoff, keepOnce, type Charger } from "../src/keeper.js";
import { Chain, DATABASE_URL, DAY, T0, config, freshDb } from "./helpers.js";

let db: Db;
beforeEach(async () => {
  await db?.end();
  db = await freshDb();
  await indexOnce(db, new Chain().plan(1).subscribed(1, 1).source(), config.deployment);
});
afterAll(() => db.end());

/** A chain with one due subscription that, like the contract, never charges twice. */
class FakeChain implements Charger {
  sent = 0;
  charged = 0;
  time = T0;
  broken = false;
  constructor(public next: ChargeOutcome = "charged") {}
  now = async () => ({ ledger: 1, time: this.time });
  previewCharge = async () => {
    if (this.broken) throw new Error("node is down");
    return this.charged ? "not_due" : this.next;
  };
  charge = async () => {
    this.sent++;
    await new Promise((r) => setTimeout(r, 30));
    const value: ChargeOutcome = this.charged ? "not_due" : this.next;
    if (value === "charged") this.charged++;
    return { hash: "h", ledger: 1, value };
  };
}
const keep = (chain: Charger, on = db) => keepOnce(on, chain, "G", async (xdr) => xdr);
const row = async () => (await db.query("SELECT retry_at, attempts FROM subscriptions WHERE id = 1")).rows[0];

it("two keepers at once make one charge", async () => {
  const chain = new FakeChain();
  const other = openDb(DATABASE_URL);
  await Promise.all([keep(chain), keep(chain, other), keep(chain), keep(chain, other)]);
  await other.end();
  expect(chain.sent).toBe(1);
  expect(chain.charged).toBe(1);
});

it("does not send a transaction that would change nothing", async () => {
  const chain = new FakeChain("past_due");
  expect(await keep(chain)).toMatchObject([{ outcome: "past_due", hash: "h" }]);
  await db.query("UPDATE subscriptions SET status = 'past_due', past_due_since = $1, retry_at = 0", [T0]);
  expect(await keep(chain)).toMatchObject([{ outcome: "past_due", hash: undefined }]);
  expect(chain.sent).toBe(1);
});

it("backs off, but wakes up when the grace time ends", async () => {
  expect([0, 1, 2, 3, 4, 20].map(backoff)).toEqual([300, 600, 1200, 2400, 3600, 3600]);
  const chain = new FakeChain("past_due");
  await db.query("UPDATE subscriptions SET status = 'past_due', past_due_since = $1", [T0]);
  await keep(chain);
  expect(await row()).toEqual({ retry_at: T0 + 300, attempts: 1 });
  expect(await keep(chain)).toEqual([]);

  chain.time = T0 + 3 * DAY - 40;
  await keep(chain);
  expect(await row()).toMatchObject({ retry_at: T0 + 3 * DAY });
  chain.time = T0 + 3 * DAY;
  chain.next = "cancelled";
  expect(await keep(chain)).toMatchObject([{ outcome: "cancelled", hash: "h" }]);
});

it("survives a node failure and tries again later", async () => {
  const chain = new FakeChain();
  chain.broken = true;
  expect(await keep(chain)).toMatchObject([{ outcome: "error" }]);
  chain.broken = false;
  expect(await keep(chain)).toEqual([]);
  chain.time += 300;
  expect(await keep(chain)).toMatchObject([{ outcome: "charged" }]);
});
