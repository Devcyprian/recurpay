extern crate std;

use crate::{
    ChargeOutcome, Error, RecurPay, RecurPayClient, Status, Subscription, MAX_LIVE, MAX_PERIOD,
    MIN_PERIOD,
};
use proptest::prelude::*;
use soroban_sdk::{
    contract, contractimpl,
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, Ledger as _, MockAuth,
        MockAuthInvoke,
    },
    token::{StellarAssetClient, TokenClient},
    Address, Env, IntoVal, Symbol,
};

const START: u64 = 1_800_000_000;
const DAY: u64 = 86_400;
const MONTH: u64 = 30 * DAY;
const GRACE: u64 = 3 * DAY;
const PRICE: i128 = 100_000_000; // 10 USDC
const FUNDS: i128 = 1_000_000 * PRICE;

struct Setup {
    e: Env,
    id: Address,
    c: RecurPayClient<'static>,
    token: Address,
    issuer: Address,
    merchant: Address,
    alice: Address,
}

impl Setup {
    fn new() -> Self {
        let e = Env::default();
        e.mock_all_auths();
        e.ledger().set_timestamp(START);
        e.ledger().set_sequence_number(1_000);
        let id = e.register(RecurPay, ());
        let issuer = Address::generate(&e);
        let token = e
            .register_stellar_asset_contract_v2(issuer.clone())
            .address();
        let merchant = Address::generate(&e);
        let alice = Address::generate(&e);
        StellarAssetClient::new(&e, &token).mint(&alice, &FUNDS);
        let c = RecurPayClient::new(&e, &id);
        Setup {
            e,
            id,
            c,
            token,
            issuer,
            merchant,
            alice,
        }
    }

    fn t(&self) -> TokenClient<'_> {
        TokenClient::new(&self.e, &self.token)
    }
    fn plan_with(&self, price: i128, trial: u64, grace: u64) -> u64 {
        self.c
            .create_plan(&self.merchant, &self.token, &price, &MONTH, &trial, &grace)
    }
    fn plan(&self) -> u64 {
        self.plan_with(PRICE, 0, GRACE)
    }
    fn until(&self) -> u32 {
        self.e.ledger().sequence() + 1_000_000
    }
    fn subscribe(&self, plan: u64, periods: i128) -> u64 {
        let price = self.c.get_plan(&plan).amount;
        self.c
            .subscribe(&self.alice, &plan, &(price * periods), &self.until())
    }
    fn sub(&self, id: u64) -> Subscription {
        self.c.get_subscription(&id)
    }
    fn at(&self, timestamp: u64) {
        self.e.ledger().set_timestamp(timestamp);
    }
    fn allowance(&self) -> i128 {
        self.t().allowance(&self.alice, &self.id)
    }
    fn revoke(&self) {
        self.t()
            .approve(&self.alice, &self.id, &0, &self.e.ledger().sequence());
    }
    fn drain(&self) {
        let other = Address::generate(&self.e);
        let balance = self.t().balance(&self.alice);
        self.t().transfer(&self.alice, &other, &balance);
    }
    /// Names of the events our contract published in the last call.
    fn events(&self) -> std::vec::Vec<std::string::String> {
        use soroban_sdk::xdr::{ContractEventBody, ScVal};
        self.e
            .events()
            .all()
            .filter_by_contract(&self.id)
            .events()
            .iter()
            .map(|ev| {
                let ContractEventBody::V0(body) = &ev.body;
                match &body.topics[0] {
                    ScVal::Symbol(s) => s.0.to_utf8_string().unwrap(),
                    _ => std::string::String::from("?"),
                }
            })
            .collect()
    }
}

macro_rules! fails {
    ($call:expr, $err:expr) => {
        assert_eq!($call.err().unwrap().unwrap(), $err)
    };
}

// ---- plans ----

#[test]
fn create_plan_stores_every_field() {
    let s = Setup::new();
    let id = s.plan_with(PRICE, DAY, GRACE);
    assert_eq!(s.events(), ["plan_created"]);
    let p = s.c.get_plan(&id);
    assert_eq!((p.id, p.amount, p.period_secs), (1, PRICE, MONTH));
    assert_eq!((p.trial_secs, p.grace_secs, p.active), (DAY, GRACE, true));
    assert_eq!((p.merchant, p.token), (s.merchant.clone(), s.token.clone()));
    assert_eq!(s.plan(), 2);
}

#[test]
fn create_plan_refuses_bad_values() {
    let s = Setup::new();
    let make = |amount: i128, period: u64, trial: u64, grace: u64| {
        s.c.try_create_plan(&s.merchant, &s.token, &amount, &period, &trial, &grace)
    };
    fails!(make(0, MONTH, 0, 0), Error::InvalidAmount);
    fails!(make(-1, MONTH, 0, 0), Error::InvalidAmount);
    fails!(make(1, MIN_PERIOD - 1, 0, 0), Error::InvalidPeriod);
    fails!(make(1, MAX_PERIOD + 1, 0, 0), Error::InvalidPeriod);
    fails!(make(1, MONTH, MAX_PERIOD + 1, 0), Error::InvalidDuration);
    fails!(make(1, MONTH, 0, MAX_PERIOD + 1), Error::InvalidDuration);
    assert!(make(1, MIN_PERIOD, 0, 0).is_ok());
    assert!(make(1, MAX_PERIOD, MAX_PERIOD, MAX_PERIOD).is_ok());
}

#[test]
fn closed_plan_refuses_new_subscribers_but_keeps_existing_ones() {
    let s = Setup::new();
    let plan = s.plan();
    let sub = s.subscribe(plan, 3);
    s.c.set_plan_active(&plan, &false);
    assert_eq!(s.events(), ["plan_status"]);
    let bob = Address::generate(&s.e);
    fails!(
        s.c.try_subscribe(&bob, &plan, &PRICE, &s.until()),
        Error::PlanInactive
    );
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&sub), ChargeOutcome::Charged);
    s.c.set_plan_active(&plan, &true);
    StellarAssetClient::new(&s.e, &s.token).mint(&bob, &PRICE);
    assert!(s.c.try_subscribe(&bob, &plan, &PRICE, &s.until()).is_ok());
}

#[test]
fn unknown_ids_are_refused() {
    let s = Setup::new();
    fails!(s.c.try_get_plan(&9), Error::PlanNotFound);
    fails!(s.c.try_set_plan_active(&9, &true), Error::PlanNotFound);
    fails!(
        s.c.try_subscribe(&s.alice, &9, &PRICE, &s.until()),
        Error::PlanNotFound
    );
    fails!(s.c.try_get_subscription(&9), Error::SubscriptionNotFound);
    fails!(s.c.try_charge(&9), Error::SubscriptionNotFound);
    fails!(s.c.try_cancel(&9, &false), Error::SubscriptionNotFound);
    fails!(s.c.try_merchant_cancel(&9), Error::SubscriptionNotFound);
    fails!(s.c.try_refund(&9, &1), Error::SubscriptionNotFound);
    fails!(
        s.c.try_top_up(&9, &1, &s.until()),
        Error::SubscriptionNotFound
    );
    fails!(
        s.c.try_switch_plan(&9, &1, &0, &s.until()),
        Error::SubscriptionNotFound
    );
    assert!(!s.c.is_active(&s.alice, &9));
}

// ---- subscribe ----

#[test]
fn subscribe_takes_first_payment_and_sets_allowance() {
    let s = Setup::new();
    let plan = s.plan();
    let id = s.subscribe(plan, 12);
    assert_eq!(s.events(), ["subscribed", "charged"]);
    let sub = s.sub(id);
    assert_eq!(sub.status, Status::Active);
    assert_eq!(sub.budget_remaining, 11 * PRICE);
    assert_eq!(sub.next_charge_at, START + MONTH);
    assert_eq!((sub.charges, sub.total_charged), (1, PRICE));
    assert_eq!(s.allowance(), 11 * PRICE);
    assert_eq!(s.t().balance(&s.merchant), PRICE);
    assert_eq!(s.t().balance(&s.id), 0);
    assert!(s.c.is_active(&s.alice, &plan));
}

#[test]
fn subscribe_needs_one_signature_covering_the_approval() {
    let s = Setup::new();
    let plan = s.plan();
    let until = s.until();
    s.c.subscribe(&s.alice, &plan, &(2 * PRICE), &until);
    let auths = s.e.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, s.alice);
    assert_eq!(
        auths[0].1,
        AuthorizedInvocation {
            function: AuthorizedFunction::Contract((
                s.id.clone(),
                Symbol::new(&s.e, "subscribe"),
                (&s.alice, plan, 2 * PRICE, until).into_val(&s.e),
            )),
            sub_invocations: std::vec![AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    s.token.clone(),
                    Symbol::new(&s.e, "approve"),
                    (&s.alice, &s.id, 2 * PRICE, until).into_val(&s.e),
                )),
                sub_invocations: std::vec![],
            }],
        }
    );
}

#[test]
fn trial_takes_nothing_until_it_ends() {
    let s = Setup::new();
    let plan = s.plan_with(PRICE, 7 * DAY, GRACE);
    let id = s.subscribe(plan, 2);
    assert_eq!(s.events(), ["subscribed"]);
    assert_eq!(s.sub(id).status, Status::Trialing);
    assert_eq!(s.t().balance(&s.merchant), 0);
    s.at(START + 7 * DAY - 1);
    assert_eq!(s.c.charge(&id), ChargeOutcome::NotDue);
    s.at(START + 7 * DAY);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    let sub = s.sub(id);
    assert_eq!(sub.status, Status::Active);
    assert_eq!(sub.next_charge_at, START + 7 * DAY + MONTH);
}

#[test]
fn subscribe_refusals() {
    let s = Setup::new();
    let plan = s.plan();
    let sub =
        |who: &Address, budget: i128, until: u32| s.c.try_subscribe(who, &plan, &budget, &until);
    fails!(sub(&s.alice, PRICE - 1, s.until()), Error::BudgetTooSmall);
    fails!(sub(&s.alice, -1, s.until()), Error::BudgetTooSmall);
    fails!(sub(&s.merchant, PRICE, s.until()), Error::SelfSubscription);
    fails!(
        sub(&s.alice, PRICE, s.e.ledger().sequence()),
        Error::InvalidExpiry
    );
    let poor = Address::generate(&s.e);
    fails!(sub(&poor, PRICE, s.until()), Error::PaymentFailed);
    // A refused first payment leaves nothing behind.
    assert_eq!(s.t().allowance(&poor, &s.id), 0);
    fails!(s.c.try_get_subscription(&1), Error::SubscriptionNotFound);

    s.subscribe(plan, 2);
    fails!(sub(&s.alice, PRICE, s.until()), Error::AlreadySubscribed);
    let other = s.plan();
    fails!(
        s.c.try_subscribe(&s.alice, &other, &i128::MAX, &s.until()),
        Error::Overflow
    );
}

#[test]
fn at_most_fifty_live_subscriptions() {
    let s = Setup::new();
    s.e.cost_estimate().budget().reset_unlimited();
    let mut last = 0;
    for _ in 0..MAX_LIVE {
        last = s.subscribe(s.plan(), 1);
    }
    let extra = s.plan();
    fails!(
        s.c.try_subscribe(&s.alice, &extra, &PRICE, &s.until()),
        Error::TooManySubscriptions
    );
    s.c.cancel(&last, &false);
    assert!(s
        .c
        .try_subscribe(&s.alice, &extra, &PRICE, &s.until())
        .is_ok());
}

// ---- charge ----

#[test]
fn charge_respects_exact_boundaries() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 5);
    assert_eq!(s.c.charge(&id), ChargeOutcome::NotDue);
    s.at(START + MONTH - 1);
    assert_eq!(s.c.charge(&id), ChargeOutcome::NotDue);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    assert_eq!(s.c.charge(&id), ChargeOutcome::NotDue);
    // One second short of a missed period keeps the original schedule.
    s.at(START + 3 * MONTH - 1);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    assert_eq!(s.sub(id).next_charge_at, START + 3 * MONTH);
    // Exactly one missed period restarts from now.
    s.at(START + 4 * MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    assert_eq!(s.sub(id).next_charge_at, START + 5 * MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::NotDue);
}

#[test]
fn late_charge_never_back_bills() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 10);
    let late = START + 5 * MONTH + 11;
    s.at(late);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    assert_eq!(s.c.charge(&id), ChargeOutcome::NotDue);
    let sub = s.sub(id);
    assert_eq!((sub.charges, sub.total_charged), (2, 2 * PRICE));
    assert_eq!(sub.next_charge_at, late + MONTH);
}

#[test]
fn separate_budgets_cannot_spend_each_other() {
    let s = Setup::new();
    let a = s.subscribe(s.plan(), 1);
    let b = s.subscribe(s.plan(), 12);
    assert_eq!(s.allowance(), 11 * PRICE);
    s.at(START + MONTH);
    // The shared allowance would easily cover A, but A's own budget is spent.
    assert_eq!(s.c.charge(&a), ChargeOutcome::PastDue);
    assert_eq!(s.sub(b).budget_remaining, 11 * PRICE);
    assert_eq!(s.allowance(), 11 * PRICE);
    for month in 1..=11 {
        s.at(START + month * MONTH);
        assert_eq!(s.c.charge(&b), ChargeOutcome::Charged);
        s.c.charge(&a);
    }
    assert_eq!(s.sub(a).total_charged, PRICE);
    assert_eq!(s.sub(b).total_charged, 12 * PRICE);
    assert_eq!(s.allowance(), 0);
}

#[test]
fn revoked_allowance_goes_past_due_then_cancelled() {
    let s = Setup::new();
    let plan = s.plan();
    let id = s.subscribe(plan, 12);
    s.revoke();
    let due = START + MONTH;
    s.at(due);
    assert_eq!(s.c.charge(&id), ChargeOutcome::PastDue);
    assert_eq!(s.events(), ["charge_failed"]);
    let sub = s.sub(id);
    assert_eq!((sub.status, sub.past_due_since), (Status::PastDue, due));
    assert_eq!(sub.next_charge_at, due);
    s.at(due + GRACE - 1);
    assert_eq!(s.c.charge(&id), ChargeOutcome::PastDue);
    assert_eq!(s.sub(id).past_due_since, due);
    assert!(s.c.is_active(&s.alice, &plan));
    s.at(due + GRACE);
    assert!(!s.c.is_active(&s.alice, &plan));
    assert_eq!(s.c.charge(&id), ChargeOutcome::Cancelled);
    assert_eq!(s.events(), ["cancelled"]);
    assert_eq!(s.sub(id).status, Status::Cancelled);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Cancelled);
    assert_eq!(s.events(), [""; 0]);
    assert_eq!(s.sub(id).total_charged, PRICE);
}

#[test]
fn zero_grace_cancels_on_first_failure() {
    let s = Setup::new();
    let id = s.subscribe(s.plan_with(PRICE, 0, 0), 1);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Cancelled);
    assert_eq!(s.events(), ["charge_failed", "cancelled"]);
}

#[test]
fn low_balance_is_recorded_and_recovers_on_the_same_schedule() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 12);
    s.drain();
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::PastDue);
    StellarAssetClient::new(&s.e, &s.token).mint(&s.alice, &PRICE);
    s.at(START + MONTH + DAY);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    let sub = s.sub(id);
    assert_eq!((sub.status, sub.past_due_since), (Status::Active, 0));
    assert_eq!(sub.next_charge_at, START + 2 * MONTH);
}

#[test]
fn frozen_balance_does_not_trap() {
    let s = Setup::new();
    let asset = s.e.register_stellar_asset_contract_v2(s.issuer.clone());
    asset
        .issuer()
        .set_flag(soroban_sdk::testutils::IssuerFlags::RevocableFlag);
    let admin = StellarAssetClient::new(&s.e, &asset.address());
    admin.mint(&s.alice, &FUNDS);
    let plan =
        s.c.create_plan(&s.merchant, &asset.address(), &PRICE, &MONTH, &0, &GRACE);
    let id = s.subscribe(plan, 12);
    admin.set_authorized(&s.alice, &false);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::PastDue);
    admin.set_authorized(&s.alice, &true);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
}

#[contract]
struct BrokenToken;

#[contractimpl]
impl BrokenToken {
    pub fn allowance(_e: Env, _from: Address, _spender: Address) -> i128 {
        i128::MAX / 4
    }
    pub fn approve(_e: Env, _from: Address, _spender: Address, _amount: i128, _until: u32) {}
    pub fn transfer_from(_e: Env, _s: Address, _f: Address, _t: Address, _amount: i128) {
        panic!("token is broken")
    }
}

#[test]
fn a_token_that_panics_becomes_past_due() {
    let s = Setup::new();
    let token = s.e.register(BrokenToken, ());
    let plan =
        s.c.create_plan(&s.merchant, &token, &PRICE, &MONTH, &DAY, &GRACE);
    let id = s.c.subscribe(&s.alice, &plan, &PRICE, &s.until());
    s.at(START + DAY);
    assert_eq!(s.c.charge(&id), ChargeOutcome::PastDue);
    assert_eq!(s.sub(id).status, Status::PastDue);
}

#[test]
fn price_and_period_are_locked() {
    let s = Setup::new();
    let plan = s.plan();
    let id = s.subscribe(plan, 3);
    // Everything a merchant can do to plans leaves the subscription as it was.
    s.c.set_plan_active(&plan, &false);
    s.plan_with(9 * PRICE, 0, 0);
    s.at(START + MONTH);
    s.c.charge(&id);
    let sub = s.sub(id);
    assert_eq!((sub.amount, sub.period_secs), (PRICE, MONTH));
    assert_eq!(sub.total_charged, 2 * PRICE);
}

// ---- allowance expiry ----

#[test]
fn expiry_is_clamped_to_the_network_maximum() {
    let s = Setup::new();
    let id = s.c.subscribe(&s.alice, &s.plan(), &(2 * PRICE), &u32::MAX);
    assert_eq!(s.sub(id).status, Status::Active);
    s.e.as_contract(&s.id, || {
        assert_eq!(
            crate::storage::expiry(&s.e, &s.alice, &s.token),
            s.e.ledger().max_live_until_ledger()
        );
    });
}

#[test]
fn a_later_subscription_never_shortens_the_expiry() {
    let s = Setup::new();
    let long = s.until();
    s.subscribe(s.plan(), 5);
    s.c.subscribe(&s.alice, &s.plan(), &PRICE, &(s.e.ledger().sequence() + 10));
    s.e.ledger().set_sequence_number(long);
    assert_eq!(s.allowance(), 4 * PRICE);
}

#[test]
fn a_lapsed_allowance_is_restored_by_a_top_up() {
    let s = Setup::new();
    let a = s.subscribe(s.plan(), 5);
    let b = s.subscribe(s.plan(), 3);
    s.e.ledger().set_sequence_number(s.until() + 1);
    assert_eq!(s.allowance(), 0);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&a), ChargeOutcome::PastDue);
    s.c.top_up(&a, &0, &s.until());
    assert_eq!(s.events(), ["topped_up"]);
    assert_eq!(s.allowance(), 6 * PRICE);
    assert_eq!(s.c.charge(&a), ChargeOutcome::Charged);
    assert_eq!(s.c.charge(&b), ChargeOutcome::Charged);
}

// ---- top up ----

#[test]
fn top_up_recovers_a_past_due_subscription() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 1);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&id), ChargeOutcome::PastDue);
    s.c.top_up(&id, &(2 * PRICE), &s.until());
    assert_eq!(s.allowance(), 2 * PRICE);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
    assert_eq!(s.sub(id).budget_remaining, PRICE);
}

#[test]
fn top_up_refusals() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 2);
    fails!(s.c.try_top_up(&id, &-1, &s.until()), Error::InvalidAmount);
    fails!(s.c.try_top_up(&id, &1, &1), Error::InvalidExpiry);
    fails!(s.c.try_top_up(&id, &i128::MAX, &s.until()), Error::Overflow);
    s.c.cancel(&id, &true);
    fails!(s.c.try_top_up(&id, &PRICE, &s.until()), Error::NotLive);
    s.c.cancel(&id, &false);
    fails!(s.c.try_top_up(&id, &PRICE, &s.until()), Error::NotLive);
}

// ---- cancel and release ----

#[test]
fn cancel_releases_only_its_own_allowance() {
    let s = Setup::new();
    let plan = s.plan();
    let a = s.subscribe(plan, 5);
    let b = s.subscribe(s.plan(), 3);
    s.c.cancel(&a, &false);
    assert_eq!(s.events(), ["cancelled"]);
    assert_eq!(s.allowance(), 2 * PRICE);
    let sub = s.sub(a);
    assert_eq!((sub.status, sub.budget_remaining), (Status::Cancelled, 0));
    assert!(!s.c.is_active(&s.alice, &plan));
    fails!(s.c.try_cancel(&a, &false), Error::NotLive);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&a), ChargeOutcome::Cancelled);
    assert_eq!(s.c.charge(&b), ChargeOutcome::Charged);
    // The plan can be joined again.
    s.subscribe(plan, 1);
}

#[test]
fn cancel_never_takes_the_allowance_below_zero() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 5);
    s.t().approve(&s.alice, &s.id, &1, &s.until());
    s.c.cancel(&id, &false);
    assert_eq!(s.allowance(), 0);
}

#[test]
fn cancel_at_period_end_keeps_access_until_then() {
    let s = Setup::new();
    let plan = s.plan();
    let id = s.subscribe(plan, 5);
    s.c.cancel(&id, &true);
    assert_eq!(s.allowance(), 0);
    let sub = s.sub(id);
    assert_eq!(
        (sub.status, sub.cancel_at_period_end),
        (Status::Active, true)
    );
    fails!(s.c.try_cancel(&id, &true), Error::NotLive);
    s.at(START + MONTH - 1);
    assert!(s.c.is_active(&s.alice, &plan));
    s.at(START + MONTH);
    assert!(!s.c.is_active(&s.alice, &plan));
    assert_eq!(s.c.charge(&id), ChargeOutcome::Cancelled);
    assert_eq!(s.sub(id).total_charged, PRICE);
}

#[test]
fn cancel_at_period_end_is_immediate_when_a_payment_is_owed() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 1);
    s.at(START + MONTH);
    s.c.charge(&id);
    s.c.cancel(&id, &true);
    assert_eq!(s.sub(id).status, Status::Cancelled);
}

#[test]
fn merchant_cancel_leaves_the_allowance_for_release_unused() {
    let s = Setup::new();
    let a = s.subscribe(s.plan(), 5);
    let b = s.subscribe(s.plan(), 3);
    s.c.merchant_cancel(&a);
    assert_eq!(s.sub(a).status, Status::Cancelled);
    assert_eq!(s.allowance(), 6 * PRICE);
    fails!(s.c.try_merchant_cancel(&a), Error::NotLive);
    assert_eq!(s.c.release_unused(&s.alice, &s.token), 2 * PRICE);
    assert_eq!(s.allowance(), 2 * PRICE);
    s.at(START + MONTH);
    assert_eq!(s.c.charge(&b), ChargeOutcome::Charged);
}

#[test]
fn release_unused_never_raises_the_allowance() {
    let s = Setup::new();
    s.subscribe(s.plan(), 5);
    s.revoke();
    assert_eq!(s.c.release_unused(&s.alice, &s.token), 0);
    assert_eq!(s.allowance(), 0);
}

#[test]
fn release_unused_ignores_other_tokens() {
    let s = Setup::new();
    s.subscribe(s.plan(), 5);
    let other =
        s.e.register_stellar_asset_contract_v2(s.issuer.clone())
            .address();
    assert_eq!(s.c.release_unused(&s.alice, &other), 0);
    assert_eq!(s.allowance(), 4 * PRICE);
}

// ---- switch plan ----

#[test]
fn switch_plan_changes_the_price_from_the_next_payment() {
    let s = Setup::new();
    let (small, big) = (s.plan(), s.plan_with(3 * PRICE, 0, DAY));
    let id = s.subscribe(small, 2);
    s.c.switch_plan(&id, &big, &(5 * PRICE), &s.until());
    assert_eq!(s.events(), ["plan_switched"]);
    assert_eq!(s.t().balance(&s.merchant), PRICE);
    let sub = s.sub(id);
    assert_eq!((sub.plan_id, sub.amount), (big, 3 * PRICE));
    assert_eq!(sub.next_charge_at, START + MONTH);
    assert_eq!(s.allowance(), 6 * PRICE);
    assert!(s.c.is_active(&s.alice, &big));
    assert!(!s.c.is_active(&s.alice, &small));
    s.at(START + MONTH);
    s.c.charge(&id);
    assert_eq!(s.t().balance(&s.merchant), 4 * PRICE);
}

#[test]
fn switch_plan_refusals() {
    let s = Setup::new();
    let (from, to) = (s.plan(), s.plan_with(3 * PRICE, 0, GRACE));
    let id = s.subscribe(from, 2);
    let go = |plan: u64, extra: i128| s.c.try_switch_plan(&id, &plan, &extra, &s.until());
    fails!(go(99, 0), Error::PlanNotFound);
    fails!(go(to, 0), Error::BudgetTooSmall);
    fails!(go(to, -1), Error::InvalidAmount);
    fails!(go(from, PRICE), Error::AlreadySubscribed);
    let stranger = Address::generate(&s.e);
    let foreign = s.c.create_plan(&stranger, &s.token, &PRICE, &MONTH, &0, &0);
    fails!(go(foreign, 0), Error::PlanMismatch);
    let token2 =
        s.e.register_stellar_asset_contract_v2(stranger.clone())
            .address();
    let other_token =
        s.c.create_plan(&s.merchant, &token2, &PRICE, &MONTH, &0, &0);
    fails!(go(other_token, 0), Error::PlanMismatch);
    s.c.set_plan_active(&to, &false);
    fails!(go(to, 9 * PRICE), Error::PlanInactive);
    s.c.set_plan_active(&to, &true);
    s.at(START + MONTH);
    fails!(go(to, 9 * PRICE), Error::PaymentDue);
    s.revoke();
    s.c.charge(&id);
    fails!(go(to, 9 * PRICE), Error::PaymentDue);
    s.c.cancel(&id, &false);
    fails!(go(to, 9 * PRICE), Error::NotLive);
}

// ---- refund ----

#[test]
fn refunds_are_capped_at_what_was_charged() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 5);
    fails!(s.c.try_refund(&id, &0), Error::InvalidAmount);
    fails!(s.c.try_refund(&id, &(PRICE + 1)), Error::RefundTooLarge);
    s.c.refund(&id, &(PRICE / 4));
    assert_eq!(s.events(), ["refunded"]);
    fails!(s.c.try_refund(&id, &PRICE), Error::RefundTooLarge);
    s.c.cancel(&id, &false);
    s.c.refund(&id, &(PRICE - PRICE / 4));
    fails!(s.c.try_refund(&id, &1), Error::RefundTooLarge);
    assert_eq!(s.t().balance(&s.alice), FUNDS);
    assert_eq!(s.sub(id).total_refunded, PRICE);
}

// ---- signatures ----

#[test]
fn every_signed_function_refuses_the_wrong_signer() {
    let s = Setup::new();
    let plan = s.plan();
    let id = s.subscribe(plan, 3);
    let until = s.until();
    let mallory = Address::generate(&s.e);
    macro_rules! refused {
        ($name:literal, $args:expr, $call:ident ( $($arg:expr),* )) => {
            assert!(
                s.c.mock_auths(&[MockAuth {
                    address: &mallory,
                    invoke: &MockAuthInvoke {
                        contract: &s.id,
                        fn_name: $name,
                        args: $args.into_val(&s.e),
                        sub_invokes: &[],
                    },
                }])
                .$call($($arg),*)
                .is_err(),
                $name
            )
        };
    }
    refused!(
        "create_plan",
        (&s.merchant, &s.token, PRICE, MONTH, 0u64, 0u64),
        try_create_plan(&s.merchant, &s.token, &PRICE, &MONTH, &0, &0)
    );
    refused!(
        "set_plan_active",
        (plan, false),
        try_set_plan_active(&plan, &false)
    );
    let plan2 = {
        s.e.mock_all_auths();
        s.plan()
    };
    refused!(
        "subscribe",
        (&s.alice, plan2, PRICE, until),
        try_subscribe(&s.alice, &plan2, &PRICE, &until)
    );
    refused!(
        "top_up",
        (id, PRICE, until),
        try_top_up(&id, &PRICE, &until)
    );
    refused!("cancel", (id, false), try_cancel(&id, &false));
    refused!("merchant_cancel", (id,), try_merchant_cancel(&id));
    refused!(
        "release_unused",
        (&s.alice, &s.token),
        try_release_unused(&s.alice, &s.token)
    );
    refused!(
        "switch_plan",
        (id, plan2, 0i128, until),
        try_switch_plan(&id, &plan2, &0, &until)
    );
    refused!("refund", (id, 1i128), try_refund(&id, &1));
    assert_eq!(s.sub(id).budget_remaining, 2 * PRICE);
}

#[test]
fn charge_needs_no_signature() {
    let s = Setup::new();
    let id = s.subscribe(s.plan(), 2);
    s.at(START + MONTH);
    s.e.set_auths(&[]);
    assert_eq!(s.c.charge(&id), ChargeOutcome::Charged);
}

// ---- randomised ----

#[derive(Clone, Debug)]
enum Step {
    Wait(u64),
    Charge(usize),
    TopUp(usize, i128),
    Cancel(usize, bool),
    Refund(usize, i128),
    Revoke,
    Release,
}

fn step() -> impl Strategy<Value = Step> {
    prop_oneof![
        3 => (1..3 * MONTH).prop_map(Step::Wait),
        5 => (0..3usize).prop_map(Step::Charge),
        2 => (0..3usize, 0..4 * PRICE).prop_map(|(i, x)| Step::TopUp(i, x)),
        1 => (0..3usize, any::<bool>()).prop_map(|(i, x)| Step::Cancel(i, x)),
        1 => (0..3usize, 1..2 * PRICE).prop_map(|(i, x)| Step::Refund(i, x)),
        1 => Just(Step::Revoke),
        1 => Just(Step::Release),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 128, failure_persistence: None, ..Default::default() })]

    #[test]
    fn total_charged_never_exceeds_the_budget(
        budgets in prop::array::uniform3(1..8i128),
        steps in prop::collection::vec(step(), 1..60),
    ) {
        let s = Setup::new();
        s.e.cost_estimate().budget().reset_unlimited();
        let ids: std::vec::Vec<u64> = (0..3)
            .map(|i| s.subscribe(s.plan_with(PRICE * (i as i128 + 1), 0, 40 * DAY), budgets[i]))
            .collect();
        let mut granted: std::vec::Vec<i128> = (0..3)
            .map(|i| PRICE * (i as i128 + 1) * budgets[i])
            .collect();
        let mut now = START;
        for step in steps {
            match step {
                Step::Wait(secs) => { now += secs; s.at(now); }
                Step::Charge(i) => {
                    let before = s.sub(ids[i]).charges;
                    let outcome = s.c.charge(&ids[i]);
                    let after = s.sub(ids[i]).charges;
                    prop_assert_eq!(after - before, u32::from(outcome == ChargeOutcome::Charged));
                }
                Step::TopUp(i, extra) => {
                    if s.c.try_top_up(&ids[i], &extra, &s.until()).is_ok() { granted[i] += extra; }
                }
                Step::Cancel(i, end) => { let _ = s.c.try_cancel(&ids[i], &end); }
                Step::Refund(i, amount) => { let _ = s.c.try_refund(&ids[i], &amount); }
                Step::Revoke => s.revoke(),
                Step::Release => { s.c.release_unused(&s.alice, &s.token); }
            }
            let mut paid = 0;
            for i in 0..3 {
                let sub = s.sub(ids[i]);
                prop_assert!(sub.total_charged <= granted[i]);
                prop_assert!(sub.budget_remaining >= 0);
                prop_assert!(sub.total_charged + sub.budget_remaining <= granted[i]);
                prop_assert_eq!(sub.total_charged, sub.amount * sub.charges as i128);
                prop_assert!(sub.total_refunded <= sub.total_charged);
                // Never more payments than periods that have started.
                prop_assert!(u64::from(sub.charges) <= (now - START) / MONTH + 1);
                paid += sub.total_charged - sub.total_refunded;
            }
            prop_assert_eq!(s.t().balance(&s.merchant), paid);
            prop_assert_eq!(s.t().balance(&s.id), 0);
        }
    }
}
