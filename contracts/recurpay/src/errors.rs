use soroban_sdk::contracterror;

/// Stable error numbers. Never renumber an existing entry; add new ones at the end.
#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No plan has this id.
    PlanNotFound = 1,
    /// No subscription has this id.
    SubscriptionNotFound = 2,
    /// The amount must be above zero (or not negative, where zero is allowed).
    InvalidAmount = 3,
    /// The period must be between 1 hour and 366 days.
    InvalidPeriod = 4,
    /// Trial and grace may each be at most 366 days.
    InvalidDuration = 5,
    /// The plan is closed to new subscribers.
    PlanInactive = 6,
    /// The budget does not cover one period.
    BudgetTooSmall = 7,
    /// `live_until` is not after the current ledger.
    InvalidExpiry = 8,
    /// The subscriber already has a live subscription to this plan.
    AlreadySubscribed = 9,
    /// The subscriber already has 50 live subscriptions.
    TooManySubscriptions = 10,
    /// The subscription is cancelled, or cancellation is already scheduled.
    NotLive = 11,
    /// The first payment could not be taken, so nothing was created.
    PaymentFailed = 12,
    /// The new plan belongs to another merchant or uses another token.
    PlanMismatch = 13,
    /// Settle the payment that is due before switching plan.
    PaymentDue = 14,
    /// The refund is larger than what was charged and not yet refunded.
    RefundTooLarge = 15,
    /// A merchant cannot subscribe to their own plan.
    SelfSubscription = 16,
    /// The amounts are too large to add up.
    Overflow = 17,
}
