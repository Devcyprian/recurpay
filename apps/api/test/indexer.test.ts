import { RecurPayError, type Plan, type Subscription } from "@recurpay/sdk";
import { afterAll, beforeEach, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { indexOnce, resetIndex } from "../src/indexer.js";
import { A, ALICE, B, CONTRACT, Chain, DAY, MONTH, PRICE, T0, TOKEN, config, freshDb } from "./helpers.js";

let db: Db;
beforeEach(async () => {
  await db?.end();
  db = await freshDb();
});
afterAll(() => db.end());

const run = (chain: Chain, options = {}) => indexOnce(db, chain.source(options), config.deployment);

async function state() {
  const out: Record<string, unknown[]> = {};
  for (const table of ["events", "plans", "subscriptions", "charges", "refunds"]) {
    out[table] = (await db.query(`SELECT * FROM ${table} ORDER BY id`)).rows;
  }
  return out;
}

function story() {
  const c = new Chain();
  c.plan(1).plan(2, B).plan(3, A, PRICE * 2n);
  c.subscribed(1, 1).charged(1, 1).subscribed(2, 2, B).charged(2, 1, B).subscribed(3, 1);
  c.time += MONTH;
  c.failed(1).toppedUp(1, PRICE * 12n).charged(1, 2).refunded(1, PRICE / 2n);
  c.switched(3, 3).cancelled(2, true, B).cancelled(2, false, B, 3);
  return c;
}

it("builds the right state from events", async () => {
  expect(await run(story())).toBe(15);
  const { subscriptions, charges, refunds } = await state();
  expect(subscriptions).toMatchObject([
    { id: 1, status: "active", charges: 2, total_refunded: String(PRICE / 2n), past_due_since: 0, live_until: 9000 },
    { id: 2, status: "cancelled", budget_remaining: "0", cancel_reason: "period_end", cancelled_at: T0 + MONTH },
    { id: 3, plan_id: 3, amount: String(PRICE * 2n) },
  ]);
  expect(charges!.map((c) => (c as { status: string }).status)).toEqual(["succeeded", "succeeded", "failed", "succeeded"]);
  expect(refunds).toHaveLength(1);
});

it("gives identical state on replay, whatever the paging", async () => {
  const chain = story();
  await run(chain);
  const first = await state();

  // The same events again, as if the cursor had been lost.
  await db.query("UPDATE cursors SET cursor = NULL, ledger = 0");
  await run(chain);
  expect(await state()).toEqual(first);

  // From nothing, one event at a time.
  await resetIndex(db, CONTRACT);
  const source = chain.source({ pageSize: 1 });
  for (let i = 0; i < chain.events.length; i++) await indexOnce(db, source, config.deployment);
  expect(await state()).toEqual(first);
});

it("stores events and cursor together or not at all", async () => {
  const chain = story();
  await db.query("ALTER TABLE refunds ADD CONSTRAINT broken CHECK (amount < 0)");
  await expect(run(chain)).rejects.toThrow("broken");
  expect((await state()).events).toEqual([]);
  expect((await db.query("SELECT cursor FROM cursors")).rows[0].cursor).toBeNull();
  await db.query("ALTER TABLE refunds DROP CONSTRAINT broken");
  expect(await run(chain)).toBe(15);
});

it("rebuilds from contract reads when the node no longer has the events", async () => {
  const plan: Plan = {
    id: 1,
    merchant: A,
    token: TOKEN,
    amount: PRICE,
    periodSecs: MONTH,
    trialSecs: 0,
    graceSecs: DAY,
    active: false,
  };
  const subscription: Subscription = {
    id: 1,
    planId: 1,
    subscriber: ALICE,
    merchant: A,
    token: TOKEN,
    amount: PRICE,
    periodSecs: MONTH,
    graceSecs: DAY,
    status: "past_due",
    budgetRemaining: PRICE,
    nextChargeAt: T0,
    pastDueSince: T0,
    cancelAtPeriodEnd: false,
    charges: 4,
    totalCharged: PRICE * 4n,
    totalRefunded: 0n,
  };
  const chain = new Chain();
  const contract = {
    getPlan: async (id: number) => (id === 1 ? plan : Promise.reject(new RecurPayError("", "PlanNotFound"))),
    getSubscription: async (id: number) =>
      id === 1 ? subscription : Promise.reject(new RecurPayError("", "SubscriptionNotFound")),
  };
  await run(chain, { oldestLedger: 8, contract });
  const { plans, subscriptions } = await state();
  expect(plans).toMatchObject([{ id: 1, active: false }]);
  expect(subscriptions).toMatchObject([{ id: 1, status: "past_due", charges: 4, budget_remaining: String(PRICE) }]);
});

it("lets only one indexer work at a time", async () => {
  const chain = story();
  const results = await Promise.all([run(chain), run(chain), run(chain)]);
  expect(results.filter((r) => r === 15)).toHaveLength(1);
  expect((await state()).events).toHaveLength(15);
});
