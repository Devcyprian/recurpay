import { formatAmount } from "@recurpay/sdk";
import { tokenCode } from "./config";

const UNITS = [
  [86_400, "day"],
  [3600, "hour"],
  [60, "minute"],
  [1, "second"],
] as const;

/** 2592000 → "30 days". Uses the largest unit that divides evenly. */
export function duration(secs: number): string {
  if (secs === 0) return "none";
  const [size, unit] = UNITS.find(([s]) => secs % s === 0)!;
  const count = secs / size;
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** 3600 → "hour", 2592000 → "30 days". For "every …" and "per …". */
export const period = (secs: number): string => duration(secs).replace(/^1 /, "");

export const money = (amount: bigint | string, token: string): string =>
  `${formatAmount(BigInt(amount)).replace(/^(-?)(\d+)/, (_, sign: string, whole: string) => sign + whole.replace(/\B(?=(\d{3})+$)/g, ","))} ${tokenCode(token)}`;

const dateTime = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export const when = (unixSecs: number): string => dateTime.format(unixSecs * 1000);

export const shortAddress = (address: string): string => `${address.slice(0, 5)}…${address.slice(-5)}`;

const STATUS = { trialing: "Free trial", active: "Active", past_due: "Payment due", cancelled: "Cancelled" } as const;
export const statusLabel = (status: string, ending = false): string =>
  ending && status !== "cancelled" ? "Ending" : (STATUS[status as keyof typeof STATUS] ?? status);

const FAILURE = {
  budget: "Its budget is used up",
  allowance: "The wallet's allowance ran out or was revoked",
  transfer: "The wallet balance was too low",
} as const;
export const failureLabel = (reason: string | null): string => FAILURE[reason as keyof typeof FAILURE] ?? "The payment failed";

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  // Wallets reject with plain objects.
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
  return "Something went wrong. Please try again.";
}
