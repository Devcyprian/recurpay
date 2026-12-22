import type { ChargeOutcome, RecurPayClient, Signer } from "@recurpay/sdk";
import { withLock, type Db } from "./db.js";

export type Charger = Pick<RecurPayClient, "now" | "previewCharge" | "charge">;

const MINUTE = 60;
const HOUR = 60 * MINUTE;

interface Due {
  id: number;
  status: string;
  attempts: number;
  past_due_since: number;
  grace_secs: number;
}

/** 5 minutes, doubling up to an hour. */
export const backoff = (attempts: number) => Math.min(5 * MINUTE * 2 ** attempts, HOUR);

export interface KeeperResult {
  subId: number;
  outcome: ChargeOutcome | "error";
  hash?: string;
  error?: string;
}

/**
 * One pass over everything that is due. The database lock keeps two keepers from
 * working at the same time; even without it the contract refuses to charge early.
 */
export function keepOnce(db: Db, chain: Charger, keeper: string, sign: Signer): Promise<KeeperResult[] | null> {
  return withLock(db, "keeper", async () => {
    const { time } = await chain.now();
    const { rows } = await db.query<Due>(
      `SELECT id, status, attempts, past_due_since, grace_secs FROM subscriptions
       WHERE status <> 'cancelled' AND next_charge_at <= $1 AND retry_at <= $1
       ORDER BY next_charge_at LIMIT 100`,
      [time],
    );
    const results: KeeperResult[] = [];
    for (const due of rows) {
      const later = (secs: number, failed: boolean) =>
        db.query("UPDATE subscriptions SET retry_at = $2, attempts = attempts + $3 WHERE id = $1", [
          due.id,
          time + secs,
          failed ? 1 : 0,
        ]);
      try {
        // Simulating is free. Only send a transaction that would change something.
        let outcome = await chain.previewCharge(due.id);
        let hash: string | undefined;
        const stillFailing = outcome === "past_due" && due.status === "past_due";
        if (outcome !== "not_due" && !stillFailing) {
          const sent = await chain.charge(keeper, due.id, sign);
          outcome = sent.value;
          hash = sent.hash;
        }
        if (outcome === "past_due") {
          // Never sleep past the end of the grace time, when it must be cancelled.
          const graceEnd = due.past_due_since ? due.past_due_since + due.grace_secs - time : due.grace_secs;
          await later(Math.max(1, Math.min(backoff(due.attempts), graceEnd)), true);
        } else {
          // Give the indexer time to see the result.
          await later(MINUTE, false);
        }
        results.push({ subId: due.id, outcome, hash });
      } catch (error) {
        await later(backoff(due.attempts), true);
        results.push({ subId: due.id, outcome: "error", error: String(error) });
      }
    }
    return results;
  });
}
