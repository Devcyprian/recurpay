/** Webhook signing and checking. Uses Web Crypto, so it runs in Node, Deno, Bun and edge workers. */

export const SIGNATURE_HEADER = "recurpay-signature";

export type WebhookEventType =
  | "subscription.created"
  | "charge.succeeded"
  | "charge.failed"
  | "subscription.cancelled"
  | "refund.created"
  | "ping";

export interface WebhookEvent {
  /** Stable across retries and resends. Store it to ignore repeats. */
  id: string;
  type: WebhookEventType;
  created: number;
  data: Record<string, unknown>;
}

const encoder = new TextEncoder();

async function hmac(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Build the signature header: HMAC-SHA256 over `<timestamp>.<body>`. */
export async function signWebhook(body: string, secret: string, timestamp: number): Promise<string> {
  return `t=${timestamp},v1=${await hmac(secret, `${timestamp}.${body}`)}`;
}

/**
 * Check a webhook and return its event. Throws if the signature is wrong or the
 * timestamp is more than `toleranceSecs` from now. Pass the raw request body.
 */
export async function verifyWebhook(
  body: string,
  signature: string | null | undefined,
  secret: string,
  { toleranceSecs = 300, now = Math.floor(Date.now() / 1000) } = {},
): Promise<WebhookEvent> {
  const match = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature ?? "");
  if (!match) throw new Error("Webhook signature header is missing or malformed");
  const timestamp = Number(match[1]);
  if (!sameText(await hmac(secret, `${timestamp}.${body}`), match[2]!)) {
    throw new Error("Webhook signature does not match");
  }
  if (Math.abs(now - timestamp) > toleranceSecs) throw new Error("Webhook timestamp is too old");
  return JSON.parse(body) as WebhookEvent;
}
