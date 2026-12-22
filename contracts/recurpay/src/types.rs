use soroban_sdk::{contracttype, Address};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Plan {
    pub id: u64,
    pub merchant: Address,
    pub token: Address,
    pub amount: i128,
    pub period_secs: u64,
    pub trial_secs: u64,
    pub grace_secs: u64,
    pub active: bool,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    Trialing = 0,
    Active = 1,
    PastDue = 2,
    Cancelled = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Subscription {
    pub id: u64,
    pub plan_id: u64,
    pub subscriber: Address,
    pub merchant: Address,
    pub token: Address,
    /// Price per period, copied from the plan. Later plan changes never reach it.
    pub amount: i128,
    pub period_secs: u64,
    pub grace_secs: u64,
    pub status: Status,
    /// The most this subscription can still take, in total.
    pub budget_remaining: i128,
    pub next_charge_at: u64,
    /// When the oldest unpaid charge first failed; 0 when nothing is owed.
    pub past_due_since: u64,
    pub cancel_at_period_end: bool,
    pub charges: u32,
    pub total_charged: i128,
    pub total_refunded: i128,
}

/// What a call to `charge` did. A failed payment is an outcome, not an error,
/// because an error would roll back the `PastDue` status.
#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ChargeOutcome {
    Charged = 0,
    NotDue = 1,
    PastDue = 2,
    Cancelled = 3,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum FailureReason {
    Budget = 0,
    Allowance = 1,
    Transfer = 2,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CancelReason {
    Subscriber = 0,
    Merchant = 1,
    PastDue = 2,
    PeriodEnd = 3,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    PlanCount,
    SubCount,
    Plan(u64),
    Sub(u64),
    /// Ids of a subscriber's live subscriptions, at most `MAX_LIVE`.
    Live(Address),
    /// (subscriber, plan id) -> live subscription id.
    PlanSub(Address, u64),
    /// (subscriber, token) -> last allowance expiry ledger used.
    AllowanceExpiry(Address, Address),
}
