#![no_std]
//! RecurPay: token subscriptions where each one can only ever spend its own budget.
//!
//! The contract has no admin, no upgrade function and never holds funds. A token
//! allowance is shared by everything a user does with one contract, so the
//! contract also stores a budget per subscription and checks both on each charge.

mod errors;
mod events;
mod storage;
mod types;

#[cfg(test)]
mod test;

pub use errors::Error;
pub use types::{CancelReason, ChargeOutcome, FailureReason, Plan, Status, Subscription};

use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env};
use types::DataKey;

pub const MIN_PERIOD: u64 = 60 * 60;
pub const MAX_PERIOD: u64 = 366 * 24 * 60 * 60;
pub const MAX_LIVE: u32 = 50;

#[contract]
pub struct RecurPay;

#[contractimpl]
impl RecurPay {
    /// Create a plan and return its id. Signed by the merchant.
    pub fn create_plan(
        e: Env,
        merchant: Address,
        token: Address,
        amount: i128,
        period_secs: u64,
        trial_secs: u64,
        grace_secs: u64,
    ) -> Result<u64, Error> {
        merchant.require_auth();
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if !(MIN_PERIOD..=MAX_PERIOD).contains(&period_secs) {
            return Err(Error::InvalidPeriod);
        }
        if trial_secs > MAX_PERIOD || grace_secs > MAX_PERIOD {
            return Err(Error::InvalidDuration);
        }
        storage::bump_instance(&e);
        let id = storage::next_id(&e, DataKey::PlanCount);
        storage::set_plan(
            &e,
            &Plan {
                id,
                merchant: merchant.clone(),
                token: token.clone(),
                amount,
                period_secs,
                trial_secs,
                grace_secs,
                active: true,
            },
        );
        events::PlanCreated {
            plan_id: id,
            merchant,
            token,
            amount,
            period_secs,
            trial_secs,
            grace_secs,
        }
        .publish(&e);
        Ok(id)
    }

    /// Close a plan to new subscribers, or reopen it. Existing subscriptions
    /// are not affected. Signed by the merchant.
    pub fn set_plan_active(e: Env, plan_id: u64, active: bool) -> Result<(), Error> {
        let mut plan = storage::plan(&e, plan_id)?;
        plan.merchant.require_auth();
        storage::bump_instance(&e);
        plan.active = active;
        storage::set_plan(&e, &plan);
        events::PlanStatus {
            plan_id,
            merchant: plan.merchant,
            active,
        }
        .publish(&e);
        Ok(())
    }

    /// Subscribe with one signature: raises the token allowance by `budget`,
    /// stores the budget and takes the first payment unless there is a trial.
    pub fn subscribe(
        e: Env,
        subscriber: Address,
        plan_id: u64,
        budget: i128,
        live_until: u32,
    ) -> Result<u64, Error> {
        subscriber.require_auth();
        storage::bump_instance(&e);
        let plan = storage::plan(&e, plan_id)?;
        if !plan.active {
            return Err(Error::PlanInactive);
        }
        if subscriber == plan.merchant {
            return Err(Error::SelfSubscription);
        }
        if budget < plan.amount {
            return Err(Error::BudgetTooSmall);
        }
        if storage::plan_sub(&e, &subscriber, plan_id).is_some() {
            return Err(Error::AlreadySubscribed);
        }
        let mut live = storage::live(&e, &subscriber);
        if live.len() >= MAX_LIVE {
            return Err(Error::TooManySubscriptions);
        }

        let current =
            TokenClient::new(&e, &plan.token).allowance(&subscriber, &e.current_contract_address());
        let target = current.checked_add(budget).ok_or(Error::Overflow)?;
        let live_until = approve(&e, &subscriber, &plan.token, target, live_until)?;

        let now = e.ledger().timestamp();
        let id = storage::next_id(&e, DataKey::SubCount);
        let mut sub = Subscription {
            id,
            plan_id,
            subscriber: subscriber.clone(),
            merchant: plan.merchant,
            token: plan.token,
            amount: plan.amount,
            period_secs: plan.period_secs,
            grace_secs: plan.grace_secs,
            status: if plan.trial_secs > 0 {
                Status::Trialing
            } else {
                Status::Active
            },
            budget_remaining: budget,
            next_charge_at: now + plan.trial_secs,
            past_due_since: 0,
            cancel_at_period_end: false,
            charges: 0,
            total_charged: 0,
            total_refunded: 0,
        };
        live.push_back(id);
        storage::set_live(&e, &subscriber, &live);
        storage::set_plan_sub(&e, &subscriber, plan_id, id);
        events::Subscribed {
            sub_id: id,
            merchant: sub.merchant.clone(),
            subscriber,
            plan_id,
            token: sub.token.clone(),
            amount: sub.amount,
            period_secs: sub.period_secs,
            grace_secs: sub.grace_secs,
            status: sub.status,
            budget_remaining: budget,
            next_charge_at: sub.next_charge_at,
            live_until,
        }
        .publish(&e);

        if sub.status == Status::Active {
            take_payment(&e, &mut sub).map_err(|_| Error::PaymentFailed)?;
        }
        storage::set_sub(&e, &sub);
        Ok(id)
    }

    /// Take at most one payment, and only when it is due. Anyone may call this.
    pub fn charge(e: Env, sub_id: u64) -> Result<ChargeOutcome, Error> {
        storage::bump_instance(&e);
        let mut sub = storage::sub(&e, sub_id)?;
        if sub.status == Status::Cancelled {
            return Ok(ChargeOutcome::Cancelled);
        }
        let now = e.ledger().timestamp();
        if now < sub.next_charge_at {
            return Ok(ChargeOutcome::NotDue);
        }
        if sub.cancel_at_period_end {
            finish(&e, &mut sub, CancelReason::PeriodEnd);
            return Ok(ChargeOutcome::Cancelled);
        }
        if sub.status == Status::PastDue && now >= sub.past_due_since + sub.grace_secs {
            finish(&e, &mut sub, CancelReason::PastDue);
            return Ok(ChargeOutcome::Cancelled);
        }

        let Err(reason) = take_payment(&e, &mut sub) else {
            storage::set_sub(&e, &sub);
            return Ok(ChargeOutcome::Charged);
        };
        if sub.status != Status::PastDue {
            sub.status = Status::PastDue;
            sub.past_due_since = now;
        }
        events::ChargeFailed {
            sub_id,
            merchant: sub.merchant.clone(),
            amount: sub.amount,
            reason,
            past_due_since: sub.past_due_since,
        }
        .publish(&e);
        if sub.grace_secs == 0 {
            finish(&e, &mut sub, CancelReason::PastDue);
            return Ok(ChargeOutcome::Cancelled);
        }
        storage::set_sub(&e, &sub);
        Ok(ChargeOutcome::PastDue)
    }

    /// Add budget and extend the allowance. `extra` may be zero to only extend
    /// the expiry. If the allowance has lapsed, it is restored to the sum of the
    /// subscriber's live budgets for this token. Signed by the subscriber.
    pub fn top_up(e: Env, sub_id: u64, extra: i128, live_until: u32) -> Result<(), Error> {
        let mut sub = storage::sub(&e, sub_id)?;
        sub.subscriber.require_auth();
        storage::bump_instance(&e);
        require_live(&sub)?;
        let live_until = add_budget(&e, &mut sub, extra, live_until)?;
        events::ToppedUp {
            sub_id,
            merchant: sub.merchant,
            extra,
            budget_remaining: sub.budget_remaining,
            live_until,
        }
        .publish(&e);
        Ok(())
    }

    /// Cancel now, or at the end of the period already paid for. Either way the
    /// unused allowance is released at once. Signed by the subscriber.
    pub fn cancel(e: Env, sub_id: u64, at_period_end: bool) -> Result<(), Error> {
        let mut sub = storage::sub(&e, sub_id)?;
        sub.subscriber.require_auth();
        storage::bump_instance(&e);
        // A scheduled cancellation may still be turned into an immediate one.
        if sub.status == Status::Cancelled || (at_period_end && sub.cancel_at_period_end) {
            return Err(Error::NotLive);
        }

        let current = TokenClient::new(&e, &sub.token)
            .allowance(&sub.subscriber, &e.current_contract_address());
        let target = (current - sub.budget_remaining).max(0);
        lower_allowance(&e, &sub.subscriber, &sub.token, current, target);
        sub.budget_remaining = 0;

        // With a payment outstanding there is no paid period left to run out.
        let paid_up = sub.status != Status::PastDue && e.ledger().timestamp() < sub.next_charge_at;
        if at_period_end && paid_up {
            sub.cancel_at_period_end = true;
            storage::set_sub(&e, &sub);
            events::Cancelled {
                sub_id,
                merchant: sub.merchant,
                reason: CancelReason::Subscriber,
                at_period_end: true,
                effective_at: sub.next_charge_at,
            }
            .publish(&e);
        } else {
            finish(&e, &mut sub, CancelReason::Subscriber);
        }
        Ok(())
    }

    /// Cancel at once. The subscriber's allowance is theirs, so it is left
    /// alone; `release_unused` lowers it. Signed by the merchant.
    pub fn merchant_cancel(e: Env, sub_id: u64) -> Result<(), Error> {
        let mut sub = storage::sub(&e, sub_id)?;
        sub.merchant.require_auth();
        storage::bump_instance(&e);
        if sub.status == Status::Cancelled {
            return Err(Error::NotLive);
        }
        finish(&e, &mut sub, CancelReason::Merchant);
        Ok(())
    }

    /// Lower the allowance to the sum of live budgets for `token` and return the
    /// result. Never raises it. Signed by the subscriber.
    pub fn release_unused(e: Env, subscriber: Address, token: Address) -> i128 {
        subscriber.require_auth();
        storage::bump_instance(&e);
        let current =
            TokenClient::new(&e, &token).allowance(&subscriber, &e.current_contract_address());
        let target = current.min(live_budgets(&e, &subscriber, &token));
        lower_allowance(&e, &subscriber, &token, current, target);
        target
    }

    /// Move to another plan of the same merchant and token. The new price
    /// applies from the next payment. Signed by the subscriber.
    pub fn switch_plan(
        e: Env,
        sub_id: u64,
        new_plan_id: u64,
        extra_budget: i128,
        live_until: u32,
    ) -> Result<(), Error> {
        let mut sub = storage::sub(&e, sub_id)?;
        sub.subscriber.require_auth();
        storage::bump_instance(&e);
        require_live(&sub)?;
        if sub.status == Status::PastDue || e.ledger().timestamp() >= sub.next_charge_at {
            return Err(Error::PaymentDue);
        }
        let plan = storage::plan(&e, new_plan_id)?;
        if !plan.active {
            return Err(Error::PlanInactive);
        }
        if plan.merchant != sub.merchant || plan.token != sub.token {
            return Err(Error::PlanMismatch);
        }
        if storage::plan_sub(&e, &sub.subscriber, new_plan_id).is_some() {
            return Err(Error::AlreadySubscribed);
        }
        let old_plan_id = sub.plan_id;
        storage::remove_plan_sub(&e, &sub.subscriber, old_plan_id);
        storage::set_plan_sub(&e, &sub.subscriber, new_plan_id, sub_id);
        sub.plan_id = new_plan_id;
        sub.amount = plan.amount;
        sub.period_secs = plan.period_secs;
        sub.grace_secs = plan.grace_secs;
        let live_until = add_budget(&e, &mut sub, extra_budget, live_until)?;
        if sub.budget_remaining < sub.amount {
            return Err(Error::BudgetTooSmall);
        }
        events::PlanSwitched {
            sub_id,
            merchant: sub.merchant,
            old_plan_id,
            new_plan_id,
            amount: sub.amount,
            period_secs: sub.period_secs,
            grace_secs: sub.grace_secs,
            budget_remaining: sub.budget_remaining,
            live_until,
        }
        .publish(&e);
        Ok(())
    }

    /// Send money back to the subscriber, up to what was charged and not yet
    /// refunded. Works on cancelled subscriptions too. Signed by the merchant.
    pub fn refund(e: Env, sub_id: u64, amount: i128) -> Result<(), Error> {
        let mut sub = storage::sub(&e, sub_id)?;
        sub.merchant.require_auth();
        storage::bump_instance(&e);
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if amount > sub.total_charged - sub.total_refunded {
            return Err(Error::RefundTooLarge);
        }
        sub.total_refunded += amount;
        storage::set_sub(&e, &sub);
        TokenClient::new(&e, &sub.token).transfer(&sub.merchant, &sub.subscriber, &amount);
        events::Refunded {
            sub_id,
            merchant: sub.merchant,
            amount,
            total_refunded: sub.total_refunded,
        }
        .publish(&e);
        Ok(())
    }

    pub fn get_plan(e: Env, plan_id: u64) -> Result<Plan, Error> {
        storage::plan(&e, plan_id)
    }

    pub fn get_subscription(e: Env, sub_id: u64) -> Result<Subscription, Error> {
        storage::sub(&e, sub_id)
    }

    /// Whether the subscriber should have access right now. True during a trial,
    /// a paid period and the grace time after one. Uses dates, so the answer is
    /// right even if nobody has called `charge` yet.
    pub fn is_active(e: Env, subscriber: Address, plan_id: u64) -> bool {
        let Some(id) = storage::plan_sub(&e, &subscriber, plan_id) else {
            return false;
        };
        let Ok(sub) = storage::sub(&e, id) else {
            return false;
        };
        let end = if sub.cancel_at_period_end {
            sub.next_charge_at
        } else if sub.status == Status::PastDue {
            sub.past_due_since + sub.grace_secs
        } else {
            sub.next_charge_at + sub.grace_secs
        };
        sub.status != Status::Cancelled && e.ledger().timestamp() < end
    }
}

fn require_live(sub: &Subscription) -> Result<(), Error> {
    if sub.status == Status::Cancelled || sub.cancel_at_period_end {
        return Err(Error::NotLive);
    }
    Ok(())
}

/// Take one period's payment and move the due date. On failure nothing changes.
fn take_payment(e: &Env, sub: &mut Subscription) -> Result<(), FailureReason> {
    if sub.budget_remaining < sub.amount {
        return Err(FailureReason::Budget);
    }
    let token = TokenClient::new(e, &sub.token);
    let contract = e.current_contract_address();
    match token.try_allowance(&sub.subscriber, &contract) {
        Ok(Ok(allowance)) if allowance >= sub.amount => {}
        _ => return Err(FailureReason::Allowance),
    }
    match token.try_transfer_from(&contract, &sub.subscriber, &sub.merchant, &sub.amount) {
        Ok(Ok(())) => {}
        _ => return Err(FailureReason::Transfer),
    }

    let now = e.ledger().timestamp();
    let next = sub.next_charge_at + sub.period_secs;
    // A whole period has gone by unpaid: restart from now, never bill for it.
    sub.next_charge_at = if now >= next {
        now + sub.period_secs
    } else {
        next
    };
    sub.status = Status::Active;
    sub.past_due_since = 0;
    sub.budget_remaining -= sub.amount;
    sub.total_charged += sub.amount;
    sub.charges += 1;
    events::Charged {
        sub_id: sub.id,
        merchant: sub.merchant.clone(),
        amount: sub.amount,
        budget_remaining: sub.budget_remaining,
        next_charge_at: sub.next_charge_at,
        charges: sub.charges,
        total_charged: sub.total_charged,
    }
    .publish(e);
    Ok(())
}

/// Mark as cancelled, store, and drop from the live indexes.
fn finish(e: &Env, sub: &mut Subscription, reason: CancelReason) {
    sub.status = Status::Cancelled;
    sub.budget_remaining = 0;
    sub.cancel_at_period_end = false;
    storage::set_sub(e, sub);
    storage::remove_plan_sub(e, &sub.subscriber, sub.plan_id);
    let mut live = storage::live(e, &sub.subscriber);
    if let Some(i) = live.first_index_of(sub.id) {
        live.remove(i);
        storage::set_live(e, &sub.subscriber, &live);
    }
    events::Cancelled {
        sub_id: sub.id,
        merchant: sub.merchant.clone(),
        reason,
        at_period_end: false,
        effective_at: e.ledger().timestamp(),
    }
    .publish(e);
}

fn live_budgets(e: &Env, subscriber: &Address, token: &Address) -> i128 {
    storage::live(e, subscriber)
        .iter()
        .filter_map(|id| storage::sub(e, id).ok())
        .filter(|s| s.token == *token)
        .fold(0i128, |sum, s| sum.saturating_add(s.budget_remaining))
}

/// Raise the stored budget and the allowance together, and store the subscription.
fn add_budget(e: &Env, sub: &mut Subscription, extra: i128, live_until: u32) -> Result<u32, Error> {
    if extra < 0 {
        return Err(Error::InvalidAmount);
    }
    sub.budget_remaining = sub
        .budget_remaining
        .checked_add(extra)
        .ok_or(Error::Overflow)?;
    storage::set_sub(e, sub);
    let current =
        TokenClient::new(e, &sub.token).allowance(&sub.subscriber, &e.current_contract_address());
    let target = current
        .checked_add(extra)
        .ok_or(Error::Overflow)?
        .max(live_budgets(e, &sub.subscriber, &sub.token));
    approve(e, &sub.subscriber, &sub.token, target, live_until)
}

/// Set the allowance. The expiry never moves earlier than one already in use,
/// because the allowance is shared, and never past the network's limit.
fn approve(
    e: &Env,
    subscriber: &Address,
    token: &Address,
    amount: i128,
    live_until: u32,
) -> Result<u32, Error> {
    if live_until <= e.ledger().sequence() {
        return Err(Error::InvalidExpiry);
    }
    let expiry = live_until
        .max(storage::expiry(e, subscriber, token))
        .min(e.ledger().max_live_until_ledger());
    TokenClient::new(e, token).approve(subscriber, &e.current_contract_address(), &amount, &expiry);
    storage::set_expiry(e, subscriber, token, expiry);
    Ok(expiry)
}

fn lower_allowance(e: &Env, subscriber: &Address, token: &Address, current: i128, target: i128) {
    if target < current {
        let expiry = storage::expiry(e, subscriber, token).max(e.ledger().sequence());
        TokenClient::new(e, token).approve(
            subscriber,
            &e.current_contract_address(),
            &target,
            &expiry,
        );
    }
}
