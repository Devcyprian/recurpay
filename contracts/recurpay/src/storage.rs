use crate::{
    errors::Error,
    types::{DataKey, Plan, Subscription},
};
use soroban_sdk::{Address, Env, IntoVal, TryFromVal, Val, Vec};

/// A call refreshes only the records it touches: to 7 days (at 5 seconds a
/// ledger) once less than 3 days remain. Rent is paid by the caller and gets
/// expensive when the network is full, so prepaying months here could make a
/// call cost more than a transaction may pay. A record that does expire is
/// archived, not lost: the next call that needs it restores it.
///
/// The contract's own code is by far the largest entry. Callers never pay for
/// it; whoever runs the keeper extends it with a separate transaction.
const TTL_TARGET: u32 = 120_960;
const TTL_THRESHOLD: u32 = 51_840;

fn ttl(e: &Env) -> (u32, u32) {
    let max = e.storage().max_ttl();
    (TTL_THRESHOLD.min(max), TTL_TARGET.min(max))
}

fn put<V: IntoVal<Env, Val>>(e: &Env, key: &DataKey, value: &V) {
    e.storage().persistent().set(key, value);
    let (threshold, target) = ttl(e);
    e.storage().persistent().extend_ttl(key, threshold, target);
}

fn read<V: TryFromVal<Env, Val>>(e: &Env, key: &DataKey) -> Option<V> {
    let value = e.storage().persistent().get(key)?;
    let (threshold, target) = ttl(e);
    e.storage().persistent().extend_ttl(key, threshold, target);
    Some(value)
}

pub fn next_id(e: &Env, counter: DataKey) -> u64 {
    let id = e.storage().instance().get(&counter).unwrap_or(0u64) + 1;
    e.storage().instance().set(&counter, &id);
    id
}

pub fn plan(e: &Env, id: u64) -> Result<Plan, Error> {
    read(e, &DataKey::Plan(id)).ok_or(Error::PlanNotFound)
}

pub fn set_plan(e: &Env, plan: &Plan) {
    put(e, &DataKey::Plan(plan.id), plan);
}

pub fn sub(e: &Env, id: u64) -> Result<Subscription, Error> {
    read(e, &DataKey::Sub(id)).ok_or(Error::SubscriptionNotFound)
}

pub fn set_sub(e: &Env, sub: &Subscription) {
    put(e, &DataKey::Sub(sub.id), sub);
}

pub fn live(e: &Env, subscriber: &Address) -> Vec<u64> {
    read(e, &DataKey::Live(subscriber.clone())).unwrap_or_else(|| Vec::new(e))
}

pub fn set_live(e: &Env, subscriber: &Address, ids: &Vec<u64>) {
    let key = DataKey::Live(subscriber.clone());
    if ids.is_empty() {
        e.storage().persistent().remove(&key);
    } else {
        put(e, &key, ids);
    }
}

pub fn plan_sub(e: &Env, subscriber: &Address, plan_id: u64) -> Option<u64> {
    read(e, &DataKey::PlanSub(subscriber.clone(), plan_id))
}

pub fn set_plan_sub(e: &Env, subscriber: &Address, plan_id: u64, sub_id: u64) {
    put(e, &DataKey::PlanSub(subscriber.clone(), plan_id), &sub_id);
}

pub fn remove_plan_sub(e: &Env, subscriber: &Address, plan_id: u64) {
    e.storage()
        .persistent()
        .remove(&DataKey::PlanSub(subscriber.clone(), plan_id));
}

pub fn expiry(e: &Env, subscriber: &Address, token: &Address) -> u32 {
    read(
        e,
        &DataKey::AllowanceExpiry(subscriber.clone(), token.clone()),
    )
    .unwrap_or(0)
}

pub fn set_expiry(e: &Env, subscriber: &Address, token: &Address, ledger: u32) {
    put(
        e,
        &DataKey::AllowanceExpiry(subscriber.clone(), token.clone()),
        &ledger,
    );
}
