/** Contract error numbers. These are stable; see contracts/recurpay/src/errors.rs. */
export const CONTRACT_ERRORS: Record<number, { name: string; message: string }> = {
  1: { name: "PlanNotFound", message: "This plan does not exist." },
  2: { name: "SubscriptionNotFound", message: "This subscription does not exist." },
  3: { name: "InvalidAmount", message: "The amount must be above zero." },
  4: { name: "InvalidPeriod", message: "The billing period must be between 1 hour and 366 days." },
  5: { name: "InvalidDuration", message: "Trial and grace time can each be at most 366 days." },
  6: { name: "PlanInactive", message: "This plan is closed to new subscribers." },
  7: { name: "BudgetTooSmall", message: "The budget must cover at least one payment." },
  8: { name: "InvalidExpiry", message: "The allowance expiry must be in the future." },
  9: { name: "AlreadySubscribed", message: "This wallet already has a subscription to this plan." },
  10: { name: "TooManySubscriptions", message: "A wallet can have at most 50 live subscriptions." },
  11: { name: "NotLive", message: "This subscription is cancelled or already set to end." },
  12: { name: "PaymentFailed", message: "The first payment did not go through. Check your balance and try again." },
  13: { name: "PlanMismatch", message: "The new plan must be from the same merchant and use the same token." },
  14: { name: "PaymentDue", message: "A payment is due. Settle it before switching plan." },
  15: { name: "RefundTooLarge", message: "The refund is more than what is left to refund." },
  16: { name: "SelfSubscription", message: "A merchant cannot subscribe to their own plan." },
  17: { name: "Overflow", message: "The amount is too large." },
};

export class RecurPayError extends Error {
  constructor(
    message: string,
    /** Contract error name, or one of the SDK's own: "Simulation", "Submission", "Timeout". */
    readonly code: string,
    readonly detail?: string,
  ) {
    super(message);
    this.name = "RecurPayError";
  }
}

/** Turn a host error string into a readable error. */
export function fromHostError(detail: string): RecurPayError {
  const number = /^\s*(?:host invocation failed\s*)?(?:Caused by:\s*)?(?:HostError: )?Error\(Contract, #(\d+)\)/i.exec(detail)?.[1];
  const known = number ? CONTRACT_ERRORS[Number(number)] : undefined;
  if (known) return new RecurPayError(known.message, known.name, detail);
  if (/trustline entry is missing/i.test(detail)) {
    return new RecurPayError("One of the accounts cannot hold this token yet. It needs a trustline.", "Simulation", detail);
  }
  if (/balance is not sufficient|resulting balance is not within/i.test(detail)) {
    return new RecurPayError("The balance is too low for this payment.", "Simulation", detail);
  }
  return new RecurPayError("The network refused this action.", "Simulation", detail);
}
