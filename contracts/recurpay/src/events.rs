use crate::types::{CancelReason, FailureReason, Status};
use soroban_sdk::{contractevent, Address};

// Each event carries enough to rebuild the affected record without a contract read.

#[contractevent]
pub struct PlanCreated {
    #[topic]
    pub plan_id: u64,
    #[topic]
    pub merchant: Address,
    pub token: Address,
    pub amount: i128,
    pub period_secs: u64,
    pub trial_secs: u64,
    pub grace_secs: u64,
}

#[contractevent]
pub struct PlanStatus {
    #[topic]
    pub plan_id: u64,
    #[topic]
    pub merchant: Address,
    pub active: bool,
}

#[contractevent]
pub struct Subscribed {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    #[topic]
    pub subscriber: Address,
    pub plan_id: u64,
    pub token: Address,
    pub amount: i128,
    pub period_secs: u64,
    pub grace_secs: u64,
    pub status: Status,
    pub budget_remaining: i128,
    pub next_charge_at: u64,
    pub live_until: u32,
}

#[contractevent]
pub struct Charged {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub budget_remaining: i128,
    pub next_charge_at: u64,
    pub charges: u32,
    pub total_charged: i128,
}

#[contractevent]
pub struct ChargeFailed {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub reason: FailureReason,
    pub past_due_since: u64,
}

#[contractevent]
pub struct ToppedUp {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    pub extra: i128,
    pub budget_remaining: i128,
    pub live_until: u32,
}

#[contractevent]
pub struct Cancelled {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    pub reason: CancelReason,
    /// True when the subscription stays usable until `effective_at`.
    pub at_period_end: bool,
    pub effective_at: u64,
}

#[contractevent]
pub struct PlanSwitched {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    pub old_plan_id: u64,
    pub new_plan_id: u64,
    pub amount: i128,
    pub period_secs: u64,
    pub grace_secs: u64,
    pub budget_remaining: i128,
    pub live_until: u32,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub sub_id: u64,
    #[topic]
    pub merchant: Address,
    pub amount: i128,
    pub total_refunded: i128,
}
