import { RecurPayError, decodeEvent, type Plan, type RecurPayClient, type RecurPayEvent, type Subscription } from "@recurpay/sdk";
import type { rpc } from "@stellar/stellar-sdk";
import { clearChainTables, transaction, withLock, type Db, type Tx } from "./db.js";
import { queueWebhook } from "./webhooks.js";

export type EventSource = Pick<RecurPayClient, "getPlan" | "getSubscription"> & {
  server: Pick<rpc.Server, "getEvents" | "getHealth" | "getLatestLedger">;
};

const PAGE = 1000;

async function savePlan(tx: Tx, p: Plan, createdAt: number) {
  await tx.query(
    `INSERT INTO plans (id, merchant, token, amount, period_secs, trial_secs, grace_secs, active, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (id) DO UPDATE SET active = excluded.active`,
    [p.id, p.merchant, p.token, p.amount, p.periodSecs, p.trialSecs, p.graceSecs, p.active, createdAt],
  );
}

/** Apply one event. Events are stored once by id, so applying it again does nothing. */
export async function applyEvent(tx: Tx, e: RecurPayEvent): Promise<void> {
  const subId = "subId" in e ? e.subId : null;
  const { rowCount } = await tx.query(
    `INSERT INTO events (id, type, sub_id, ledger, closed_at, tx_hash) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING`,
    [e.id, e.type, subId, e.ledger, e.closedAt, e.txHash],
  );
  if (!rowCount) return;

  const sub = (set: string, values: unknown[]) =>
    tx.query(`UPDATE subscriptions SET ${set} WHERE id = $1`, [subId, ...values]);

  switch (e.type) {
    case "plan_created":
      await savePlan(tx, { ...e, id: e.planId, active: true }, e.closedAt);
      return;
    case "plan_status":
      await tx.query("UPDATE plans SET active = $2 WHERE id = $1", [e.planId, e.active]);
      return;
    case "subscribed":
      await tx.query(
        `INSERT INTO subscriptions (id, plan_id, subscriber, merchant, token, amount, period_secs, grace_secs,
           status, budget_remaining, next_charge_at, live_until, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (id) DO UPDATE SET live_until = excluded.live_until, created_at = excluded.created_at`,
        [
          e.subId,
          e.planId,
          e.subscriber,
          e.merchant,
          e.token,
          e.amount,
          e.periodSecs,
          e.graceSecs,
          e.status,
          e.budgetRemaining,
          e.nextChargeAt,
          e.liveUntil,
          e.closedAt,
        ],
      );
      await queueWebhook(tx, e, "subscription.created");
      return;
    case "charged":
      await sub(
        `status = 'active', budget_remaining = $2, next_charge_at = $3, charges = $4, total_charged = $5,
         past_due_since = 0, last_failure = NULL, attempts = 0, retry_at = 0`,
        [e.budgetRemaining, e.nextChargeAt, e.charges, e.totalCharged],
      );
      await saveCharge(tx, e, "succeeded", null);
      await queueWebhook(tx, e, "charge.succeeded");
      return;
    case "charge_failed":
      await sub("status = 'past_due', past_due_since = $2, last_failure = $3", [e.pastDueSince, e.reason]);
      await saveCharge(tx, e, "failed", e.reason);
      await queueWebhook(tx, e, "charge.failed");
      return;
    case "topped_up":
      await sub("budget_remaining = $2, live_until = $3, attempts = 0, retry_at = 0", [e.budgetRemaining, e.liveUntil]);
      return;
    case "plan_switched":
      await sub(
        "plan_id = $2, amount = $3, period_secs = $4, grace_secs = $5, budget_remaining = $6, live_until = $7",
        [e.newPlanId, e.amount, e.periodSecs, e.graceSecs, e.budgetRemaining, e.liveUntil],
      );
      return;
    case "cancelled":
      if (e.atPeriodEnd) {
        await sub("cancel_at_period_end = true, budget_remaining = 0, cancel_reason = $2", [e.reason]);
        return;
      }
      await sub(
        `status = 'cancelled', cancel_at_period_end = false, budget_remaining = 0, cancelled_at = $2, cancel_reason = $3`,
        [e.effectiveAt, e.reason],
      );
      await queueWebhook(tx, e, "subscription.cancelled");
      return;
    case "refunded":
      await sub("total_refunded = $2", [e.totalRefunded]);
      await tx.query(
        `INSERT INTO refunds (id, sub_id, plan_id, merchant, subscriber, token, amount, tx_hash, created_at)
         SELECT $1, id, plan_id, merchant, subscriber, token, $3, $4, $5 FROM subscriptions WHERE id = $2`,
        [e.id, e.subId, e.amount, e.txHash, e.closedAt],
      );
      await queueWebhook(tx, e, "refund.created");
  }
}

async function saveCharge(
  tx: Tx,
  e: Extract<RecurPayEvent, { type: "charged" | "charge_failed" }>,
  status: string,
  reason: string | null,
) {
  await tx.query(
    `INSERT INTO charges (id, sub_id, plan_id, merchant, subscriber, token, amount, status, reason, tx_hash, created_at)
     SELECT $1, id, plan_id, merchant, subscriber, token, $3, $4, $5, $6, $7 FROM subscriptions WHERE id = $2`,
    [e.id, e.subId, e.amount, status, reason, e.txHash, e.closedAt],
  );
}

/** Read records one id at a time until the contract says there are no more. */
async function* readAll<T>(read: (id: number) => Promise<T>, missing: string): AsyncGenerator<T> {
  for (let id = 1; ; id++) {
    try {
      yield await read(id);
    } catch (error) {
      if (error instanceof RecurPayError && error.code === missing) return;
      throw error;
    }
  }
}

/**
 * Rebuild plans and subscriptions from contract reads. Needed when the RPC node
 * no longer has the events we are missing. Older payment history cannot be
 * recovered this way, but the totals on each subscription can.
 */
export async function rebuild(db: Db, source: EventSource, contractId: string): Promise<void> {
  // Events from here on are applied on top. They carry absolute values, so any
  // that overlap with the reads below settle on the right state.
  const start = await source.server.getLatestLedger();
  const plans: Plan[] = [];
  const subs: Subscription[] = [];
  for await (const p of readAll((id) => source.getPlan(id), "PlanNotFound")) plans.push(p);
  for await (const s of readAll((id) => source.getSubscription(id), "SubscriptionNotFound")) subs.push(s);
  const time = Number(start.closeTime);

  await transaction(db, async (tx) => {
    // Keep what events alone can tell us.
    const { rows: known } = await tx.query<{ id: number; created_at: number; live_until: number }>(
      "SELECT id, created_at, live_until FROM subscriptions",
    );
    const { rows: knownPlans } = await tx.query<{ id: number; created_at: number }>("SELECT id, created_at FROM plans");
    await tx.query("TRUNCATE plans, subscriptions");
    for (const p of plans) await savePlan(tx, p, knownPlans.find((k) => k.id === p.id)?.created_at ?? time);
    for (const s of subs) {
      const before = known.find((k) => k.id === s.id);
      await tx.query(
        `INSERT INTO subscriptions (id, plan_id, subscriber, merchant, token, amount, period_secs, grace_secs, status,
           budget_remaining, next_charge_at, past_due_since, cancel_at_period_end, charges, total_charged,
           total_refunded, live_until, created_at, cancelled_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
        [
          s.id,
          s.planId,
          s.subscriber,
          s.merchant,
          s.token,
          s.amount,
          s.periodSecs,
          s.graceSecs,
          s.status,
          s.budgetRemaining,
          s.nextChargeAt,
          s.pastDueSince,
          s.cancelAtPeriodEnd,
          s.charges,
          s.totalCharged,
          s.totalRefunded,
          before?.live_until ?? 0,
          before?.created_at ?? time,
          s.status === "cancelled" ? time : null,
        ],
      );
    }
    await tx.query("UPDATE cursors SET cursor = NULL, ledger = $2, ledger_time = $3 WHERE contract_id = $1", [
      contractId,
      start.sequence,
      time,
    ]);
  });
}

export async function resetIndex(db: Db, contractId: string): Promise<void> {
  await transaction(db, async (tx) => {
    await clearChainTables(tx);
    await tx.query("INSERT INTO cursors (contract_id) VALUES ($1)", [contractId]);
  });
}

/** Fetch and store everything new. Returns how many events were read, or null if another worker is on it. */
export function indexOnce(
  db: Db,
  source: EventSource,
  { contractId, deployedLedger }: { contractId: string; deployedLedger: number },
): Promise<number | null> {
  return withLock(db, "indexer", async () => {
    let total = 0;
    for (;;) {
      const { rows } = await db.query<{ cursor: string | null; ledger: number }>(
        "SELECT cursor, ledger FROM cursors WHERE contract_id = $1",
        [contractId],
      );
      const at = rows[0]!;
      const next = Math.max(at.ledger, deployedLedger);
      const { oldestLedger } = await source.server.getHealth();
      if (next < oldestLedger) {
        await rebuild(db, source, contractId);
        continue;
      }
      const filters = [{ type: "contract" as const, contractIds: [contractId] }];
      const page = await source.server.getEvents(
        at.cursor ? { filters, cursor: at.cursor, limit: PAGE } : { filters, startLedger: next, limit: PAGE },
      );
      await transaction(db, async (tx) => {
        for (const raw of page.events) {
          const event = decodeEvent(raw);
          if (event) await applyEvent(tx, event);
        }
        const last = page.events.at(-1)?.ledger;
        const full = page.events.length === PAGE;
        await tx.query("UPDATE cursors SET cursor = $2, ledger = $3, ledger_time = $4 WHERE contract_id = $1", [
          contractId,
          page.cursor,
          full && last ? last : page.latestLedger,
          Number(page.latestLedgerCloseTime),
        ]);
      });
      total += page.events.length;
      if (page.events.length < PAGE) return total;
    }
  });
}
