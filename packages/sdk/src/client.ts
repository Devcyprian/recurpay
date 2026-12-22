import {
  Account,
  Asset,
  BASE_FEE,
  Contract,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { RecurPayError, fromHostError } from "./errors.js";
import {
  CHARGE_OUTCOME,
  STATUS,
  type ChargeOutcome,
  type NetworkConfig,
  type Plan,
  type Signer,
  type Subscription,
  type TxResult,
} from "./types.js";

/** Reads are simulated, so they need a source account that never has to exist. */
const READ_SOURCE = StrKey.encodeEd25519PublicKey(new Uint8Array(32) as Buffer);
/** The most we offer above the resource fee, in stroops. The network charges the going rate. */
const INCLUSION_FEE = String(Number(BASE_FEE) * 100);
const TX_TIMEOUT_SECS = 180;

export interface TokenInfo {
  contractId: string;
  code: string;
  /** Classic issuer; absent for XLM and for tokens without a classic asset. */
  issuer?: string;
}

export type HoldingState =
  | { state: "ready"; balance: bigint }
  /** The account does not exist on the network yet. */
  | { state: "unfunded"; balance: 0n }
  /** A classic account needs a trustline before it can hold this token. */
  | { state: "no_trustline"; balance: 0n };

export interface CreatePlanInput {
  token: string;
  amount: bigint;
  periodSecs: number;
  trialSecs?: number;
  graceSecs?: number;
}

const arg = {
  address: (v: string) => nativeToScVal(v, { type: "address" }),
  i128: (v: bigint) => nativeToScVal(v, { type: "i128" }),
  u64: (v: number | bigint) => nativeToScVal(BigInt(v), { type: "u64" }),
  u32: (v: number) => nativeToScVal(v, { type: "u32" }),
  bool: (v: boolean) => nativeToScVal(v),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- shape is fixed by the contract
type RawRecord = Record<string, any>;

function toPlan(r: RawRecord): Plan {
  return {
    id: Number(r.id),
    merchant: r.merchant,
    token: r.token,
    amount: BigInt(r.amount),
    periodSecs: Number(r.period_secs),
    trialSecs: Number(r.trial_secs),
    graceSecs: Number(r.grace_secs),
    active: r.active,
  };
}

function toSubscription(r: RawRecord): Subscription {
  return {
    id: Number(r.id),
    planId: Number(r.plan_id),
    subscriber: r.subscriber,
    merchant: r.merchant,
    token: r.token,
    amount: BigInt(r.amount),
    periodSecs: Number(r.period_secs),
    graceSecs: Number(r.grace_secs),
    status: STATUS[Number(r.status)]!,
    budgetRemaining: BigInt(r.budget_remaining),
    nextChargeAt: Number(r.next_charge_at),
    pastDueSince: Number(r.past_due_since),
    cancelAtPeriodEnd: r.cancel_at_period_end,
    charges: Number(r.charges),
    totalCharged: BigInt(r.total_charged),
    totalRefunded: BigInt(r.total_refunded),
  };
}

export class RecurPayClient {
  readonly server: rpc.Server;

  constructor(readonly config: NetworkConfig) {
    this.server = new rpc.Server(config.rpcUrl, { allowHttp: config.rpcUrl.startsWith("http://") });
  }

  // ---- reads ----

  getPlan = async (planId: number) => toPlan(await this.read("get_plan", [arg.u64(planId)]));

  getSubscription = async (subId: number) => toSubscription(await this.read("get_subscription", [arg.u64(subId)]));

  /** Whether this wallet should have access right now, including any grace time. */
  isActive = (subscriber: string, planId: number): Promise<boolean> =>
    this.read("is_active", [arg.address(subscriber), arg.u64(planId)]);

  /** What RecurPay may currently take from this wallet, across all its subscriptions. */
  getAllowance = (owner: string, token: string): Promise<bigint> =>
    this.read("allowance", [arg.address(owner), arg.address(this.config.contractId)], token);

  /** Ledger sequence and time. Use this clock for due dates, not the local one. */
  async now(): Promise<{ ledger: number; time: number }> {
    const latest = await this.server.getLatestLedger();
    return { ledger: latest.sequence, time: Number(latest.closeTime) };
  }

  /** Balance, or why the wallet cannot hold this token yet. */
  async getHolding(owner: string, token: TokenInfo): Promise<HoldingState> {
    if (StrKey.isValidEd25519PublicKey(owner)) {
      const account = await this.server.getAccountEntry(owner).catch((e: unknown) => {
        if (/not found/i.test(String(e))) return null;
        throw e;
      });
      if (!account) return { state: "unfunded", balance: 0n };
      if (token.issuer && token.issuer !== owner) {
        const line = await this.server.getTrustline(owner, new Asset(token.code, token.issuer)).catch((e: unknown) => {
          if (/not found/i.test(String(e))) return null;
          throw e;
        });
        if (!line) return { state: "no_trustline", balance: 0n };
      }
    }
    return { state: "ready", balance: await this.read<bigint>("balance", [arg.address(owner)], token.contractId) };
  }

  /**
   * The ledger at which an allowance covering `seconds` from now should expire,
   * with a 10% margin, and whether the network's limit cuts it short.
   */
  async expiryFor(seconds: number): Promise<{ liveUntil: number; clamped: boolean; maxSeconds: number }> {
    const key = xdr.LedgerKey.configSetting(
      new xdr.LedgerKeyConfigSetting({ configSettingId: xdr.ConfigSettingId.configSettingStateArchival }),
    );
    const [{ sequence }, entries] = await Promise.all([
      this.server.getLatestLedger(),
      this.server.getLedgerEntries(key),
    ]);
    const maxTtl = readMaxTtl(entries);
    const wanted = Math.ceil((seconds * 1.1) / LEDGER_SECS);
    const ttl = Math.min(wanted, maxTtl - 1);
    return { liveUntil: sequence + ttl, clamped: wanted > ttl, maxSeconds: ttl * LEDGER_SECS };
  }

  // ---- merchant actions ----

  createPlan = (merchant: string, plan: CreatePlanInput, sign: Signer): Promise<TxResult<number>> =>
    this.write(
      merchant,
      "create_plan",
      [
        arg.address(merchant),
        arg.address(plan.token),
        arg.i128(plan.amount),
        arg.u64(plan.periodSecs),
        arg.u64(plan.trialSecs ?? 0),
        arg.u64(plan.graceSecs ?? 0),
      ],
      sign,
      Number,
    );

  setPlanActive = (merchant: string, planId: number, active: boolean, sign: Signer) =>
    this.write(merchant, "set_plan_active", [arg.u64(planId), arg.bool(active)], sign, () => undefined);

  merchantCancel = (merchant: string, subId: number, sign: Signer) =>
    this.write(merchant, "merchant_cancel", [arg.u64(subId)], sign, () => undefined);

  refund = (merchant: string, subId: number, amount: bigint, sign: Signer) =>
    this.write(merchant, "refund", [arg.u64(subId), arg.i128(amount)], sign, () => undefined);

  // ---- subscriber actions ----

  /** One signature: sets the allowance, stores the budget and takes the first payment. */
  subscribe = (
    subscriber: string,
    input: { planId: number; budget: bigint; liveUntil: number },
    sign: Signer,
  ): Promise<TxResult<number>> =>
    this.write(
      subscriber,
      "subscribe",
      [arg.address(subscriber), arg.u64(input.planId), arg.i128(input.budget), arg.u32(input.liveUntil)],
      sign,
      Number,
    );

  topUp = (subscriber: string, input: { subId: number; extra: bigint; liveUntil: number }, sign: Signer) =>
    this.write(
      subscriber,
      "top_up",
      [arg.u64(input.subId), arg.i128(input.extra), arg.u32(input.liveUntil)],
      sign,
      () => undefined,
    );

  cancel = (subscriber: string, subId: number, atPeriodEnd: boolean, sign: Signer) =>
    this.write(subscriber, "cancel", [arg.u64(subId), arg.bool(atPeriodEnd)], sign, () => undefined);

  /** Lowers the allowance to what live subscriptions still need. Returns the new allowance. */
  releaseUnused = (subscriber: string, token: string, sign: Signer): Promise<TxResult<bigint>> =>
    this.write(subscriber, "release_unused", [arg.address(subscriber), arg.address(token)], sign, (v) => v as bigint);

  switchPlan = (
    subscriber: string,
    input: { subId: number; newPlanId: number; extraBudget: bigint; liveUntil: number },
    sign: Signer,
  ) =>
    this.write(
      subscriber,
      "switch_plan",
      [arg.u64(input.subId), arg.u64(input.newPlanId), arg.i128(input.extraBudget), arg.u32(input.liveUntil)],
      sign,
      () => undefined,
    );

  // ---- anyone ----

  /** Take a payment if one is due. `payer` only pays the network fee. */
  charge = (payer: string, subId: number, sign: Signer): Promise<TxResult<ChargeOutcome>> =>
    this.write(payer, "charge", [arg.u64(subId)], sign, (v) => CHARGE_OUTCOME[Number(v)]!);

  /** What `charge` would do right now, without sending anything. */
  previewCharge = async (subId: number): Promise<ChargeOutcome> =>
    CHARGE_OUTCOME[Number(await this.read("charge", [arg.u64(subId)]))]!;

  /** Let a classic account hold a token. */
  addTrustline = async (owner: string, token: TokenInfo, sign: Signer): Promise<TxResult<undefined>> => {
    if (!token.issuer) throw new RecurPayError(`${token.code} does not need a trustline`, "Submission");
    const op = Operation.changeTrust({ asset: new Asset(token.code, token.issuer) });
    const tx = await this.build(await this.server.getAccount(owner), op);
    const done = await this.submit(await sign(tx.toXDR(), this.signOpts(owner)));
    return { ...done, value: undefined };
  };

  // ---- plumbing ----

  private signOpts(address: string) {
    return { networkPassphrase: this.config.networkPassphrase, address };
  }

  private async build(source: Account, op: xdr.Operation): Promise<Transaction> {
    // Time bounds use ledger time, so a wrong clock on the user's device does no harm.
    const { time } = await this.now();
    return new TransactionBuilder(source, {
      fee: INCLUSION_FEE,
      networkPassphrase: this.config.networkPassphrase,
      timebounds: { minTime: 0, maxTime: time + TX_TIMEOUT_SECS },
    })
      .addOperation(op)
      .build();
  }

  private async read<T>(method: string, args: xdr.ScVal[], contractId = this.config.contractId): Promise<T> {
    const tx = await this.build(new Account(READ_SOURCE, "0"), new Contract(contractId).call(method, ...args));
    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw fromHostError(sim.error);
    return scValToNative(sim.result!.retval) as T;
  }

  private async write<T>(
    source: string,
    method: string,
    args: xdr.ScVal[],
    sign: Signer,
    parse: (value: unknown) => T,
  ): Promise<TxResult<T>> {
    const op = new Contract(this.config.contractId).call(method, ...args);
    let tx = await this.build(await this.server.getAccount(source), op);
    let sim = await this.server.simulateTransaction(tx);

    if (rpc.Api.isSimulationRestore(sim)) {
      // Storage this call needs has been archived. Bring it back first.
      const restore = new TransactionBuilder(await this.server.getAccount(source), {
        fee: String(Number(INCLUSION_FEE) + Number(sim.restorePreamble.minResourceFee)),
        networkPassphrase: this.config.networkPassphrase,
        timebounds: tx.timeBounds!,
      })
        .addOperation(Operation.restoreFootprint({}))
        .setSorobanData(sim.restorePreamble.transactionData.build())
        .build();
      await this.submit(await sign(restore.toXDR(), this.signOpts(source)));
      tx = await this.build(await this.server.getAccount(source), op);
      sim = await this.server.simulateTransaction(tx);
    }
    if (rpc.Api.isSimulationError(sim)) throw fromHostError(sim.error);

    const ready = rpc.assembleTransaction(tx, sim).build();
    const { hash, ledger, returnValue } = await this.submit(await sign(ready.toXDR(), this.signOpts(source)));
    return { hash, ledger, value: parse(returnValue ? scValToNative(returnValue) : undefined) };
  }

  /** Send a signed transaction and wait until it is in a ledger. */
  async submit(signedXdr: string): Promise<{ hash: string; ledger: number; returnValue?: xdr.ScVal }> {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.config.networkPassphrase);
    let sent = await this.server.sendTransaction(tx);
    for (let i = 0; sent.status === "TRY_AGAIN_LATER" && i < 5; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      sent = await this.server.sendTransaction(tx);
    }
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw new RecurPayError(
        "The network did not accept the transaction. Please try again.",
        "Submission",
        sent.errorResult ? JSON.stringify(sent.errorResult.result) : sent.status,
      );
    }
    const done = await this.server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 1000 });
    if (done.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash: sent.hash, ledger: done.ledger, returnValue: done.returnValue };
    }
    if (done.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new RecurPayError(
        "The transaction failed. Something may have changed while you were signing; please try again.",
        "Submission",
        sent.hash,
      );
    }
    throw new RecurPayError(
      "The network has not confirmed the transaction yet. Check again shortly before retrying.",
      "Timeout",
      sent.hash,
    );
  }
}

/** Average seconds between ledgers, used to turn a duration into an expiry ledger. */
export const LEDGER_SECS = 5;

function readMaxTtl(entries: rpc.Api.GetLedgerEntriesResponse): number {
  const entry = entries.entries[0]?.val;
  if (entry?.type === "configSetting" && entry.configSetting.type === "configSettingStateArchival") {
    return entry.configSetting.stateArchivalSettings.maxEntryTtl;
  }
  throw new RecurPayError("Could not read the network's allowance limit.", "Simulation");
}
