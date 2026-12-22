import { scValToNative, type rpc } from "@stellar/stellar-sdk";
import {
  CANCEL_REASON,
  FAILURE_REASON,
  STATUS,
  type CancelReason,
  type FailureReason,
  type Status,
} from "./types.js";

type SubEvent<T extends string, D> = { type: T; subId: number; merchant: string } & D;

export type RecurPayEventData =
  | {
      type: "plan_created";
      planId: number;
      merchant: string;
      token: string;
      amount: bigint;
      periodSecs: number;
      trialSecs: number;
      graceSecs: number;
    }
  | { type: "plan_status"; planId: number; merchant: string; active: boolean }
  | SubEvent<
      "subscribed",
      {
        subscriber: string;
        planId: number;
        token: string;
        amount: bigint;
        periodSecs: number;
        graceSecs: number;
        status: Status;
        budgetRemaining: bigint;
        nextChargeAt: number;
        liveUntil: number;
      }
    >
  | SubEvent<
      "charged",
      { amount: bigint; budgetRemaining: bigint; nextChargeAt: number; charges: number; totalCharged: bigint }
    >
  | SubEvent<"charge_failed", { amount: bigint; reason: FailureReason; pastDueSince: number }>
  | SubEvent<"topped_up", { extra: bigint; budgetRemaining: bigint; liveUntil: number }>
  | SubEvent<"cancelled", { reason: CancelReason; atPeriodEnd: boolean; effectiveAt: number }>
  | SubEvent<
      "plan_switched",
      {
        oldPlanId: number;
        newPlanId: number;
        amount: bigint;
        periodSecs: number;
        graceSecs: number;
        budgetRemaining: bigint;
        liveUntil: number;
      }
    >
  | SubEvent<"refunded", { amount: bigint; totalRefunded: bigint }>;

export type RecurPayEvent = RecurPayEventData & {
  /** Unique and increasing: the RPC event id. */
  id: string;
  ledger: number;
  /** Ledger close time in unix seconds. */
  closedAt: number;
  txHash: string;
};

type Raw = Record<string, unknown>;
const n = (v: unknown) => Number(v);
const b = (v: unknown) => BigInt(v as bigint);

function decodeData(name: string, topics: unknown[], d: Raw): RecurPayEventData | null {
  const [id, merchantRaw, extraTopic] = topics;
  const merchant = String(merchantRaw);
  if (name === "plan_created") {
    return {
      type: name,
      planId: n(id),
      merchant,
      token: String(d.token),
      amount: b(d.amount),
      periodSecs: n(d.period_secs),
      trialSecs: n(d.trial_secs),
      graceSecs: n(d.grace_secs),
    };
  }
  if (name === "plan_status") return { type: name, planId: n(id), merchant, active: Boolean(d.active) };

  const base = { subId: n(id), merchant };
  switch (name) {
    case "subscribed":
      return {
        type: name,
        ...base,
        subscriber: String(extraTopic),
        planId: n(d.plan_id),
        token: String(d.token),
        amount: b(d.amount),
        periodSecs: n(d.period_secs),
        graceSecs: n(d.grace_secs),
        status: STATUS[n(d.status)]!,
        budgetRemaining: b(d.budget_remaining),
        nextChargeAt: n(d.next_charge_at),
        liveUntil: n(d.live_until),
      };
    case "charged":
      return {
        type: name,
        ...base,
        amount: b(d.amount),
        budgetRemaining: b(d.budget_remaining),
        nextChargeAt: n(d.next_charge_at),
        charges: n(d.charges),
        totalCharged: b(d.total_charged),
      };
    case "charge_failed":
      return {
        type: name,
        ...base,
        amount: b(d.amount),
        reason: FAILURE_REASON[n(d.reason)]!,
        pastDueSince: n(d.past_due_since),
      };
    case "topped_up":
      return {
        type: name,
        ...base,
        extra: b(d.extra),
        budgetRemaining: b(d.budget_remaining),
        liveUntil: n(d.live_until),
      };
    case "cancelled":
      return {
        type: name,
        ...base,
        reason: CANCEL_REASON[n(d.reason)]!,
        atPeriodEnd: Boolean(d.at_period_end),
        effectiveAt: n(d.effective_at),
      };
    case "plan_switched":
      return {
        type: name,
        ...base,
        oldPlanId: n(d.old_plan_id),
        newPlanId: n(d.new_plan_id),
        amount: b(d.amount),
        periodSecs: n(d.period_secs),
        graceSecs: n(d.grace_secs),
        budgetRemaining: b(d.budget_remaining),
        liveUntil: n(d.live_until),
      };
    case "refunded":
      return { type: name, ...base, amount: b(d.amount), totalRefunded: b(d.total_refunded) };
    default:
      return null;
  }
}

/** Decode one RPC event. Returns null for events this contract does not define. */
export function decodeEvent(event: rpc.Api.EventResponse): RecurPayEvent | null {
  const [name, ...topics] = event.topic.map((t) => scValToNative(t) as unknown);
  const data = decodeData(String(name), topics, scValToNative(event.value) as Raw);
  if (!data) return null;
  return {
    ...data,
    id: event.id,
    ledger: event.ledger,
    closedAt: Math.floor(Date.parse(event.ledgerClosedAt) / 1000),
    txHash: event.txHash,
  };
}
