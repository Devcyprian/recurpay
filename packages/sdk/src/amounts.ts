/** Format a token amount without ever using floating point. `trim` drops zeros past two decimals. */
export function formatAmount(amount: bigint, decimals = 7, trim = true): string {
  const negative = amount < 0n;
  const digits = (negative ? -amount : amount).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  let fraction = decimals > 0 ? digits.slice(-decimals) : "";
  if (trim) fraction = fraction.replace(/0+$/, "").padEnd(Math.min(2, decimals), "0");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** Parse a decimal string such as "12.50". Throws on anything ambiguous. */
export function parseAmount(text: string, decimals = 7): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) throw new Error("Enter an amount such as 12.50");
  const [, whole = "0", fraction = ""] = match;
  if (fraction.length > decimals) throw new Error(`Use at most ${decimals} decimal places`);
  return BigInt(whole + fraction.padEnd(decimals, "0"));
}
