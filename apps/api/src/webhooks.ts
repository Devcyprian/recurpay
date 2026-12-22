import { randomBytes } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import type { RecurPayEvent } from "@recurpay/sdk";
import { SIGNATURE_HEADER, signWebhook, type WebhookEvent, type WebhookEventType } from "@recurpay/sdk/webhooks";
import { transaction, type Db, type Tx } from "./db.js";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
/** Waits after each failed attempt. When they run out the delivery is marked failed. */
export const RETRY_DELAYS = [MINUTE, 5 * MINUTE, 30 * MINUTE, 2 * HOUR, 6 * HOUR, 12 * HOUR];
const TIMEOUT_MS = 10_000;

export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** Queue an event for each of the merchant's endpoints, in the same transaction that stores it. */
export async function queueWebhook(tx: Tx, e: RecurPayEvent, type: WebhookEventType): Promise<void> {
  const { rows } = await tx.query<{ id: string }>("SELECT id FROM webhook_endpoints WHERE merchant = $1", [e.merchant]);
  if (!rows.length || !("subId" in e)) return;
  const { id, closedAt, ledger, ...rest } = e;
  const { rows: subs } = await tx.query("SELECT subscriber, plan_id, token FROM subscriptions WHERE id = $1", [e.subId]);
  const data: Record<string, unknown> = { ...subs[0], ledger };
  for (const [key, value] of Object.entries(rest)) if (key !== "type") data[snake(key)] = typeof value === "bigint" ? value.toString() : value;
  for (const row of rows) await insertDelivery(tx, row.id, { id, type, created: closedAt, data });
}

export async function insertDelivery(tx: Tx | Db, endpointId: string, event: WebhookEvent): Promise<void> {
  await tx.query(
    `INSERT INTO webhook_deliveries (endpoint_id, event_id, type, body) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [endpointId, event.id, event.type, JSON.stringify(event)],
  );
}

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) {
  blocked.addSubnet(net, bits, "ipv4");
}
// Only global unicast IPv6 is public; tunnels that embed IPv4 are refused too.
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");
for (const [net, bits] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  blocked.addSubnet(net, bits, "ipv6");
}

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family === 6) return publicV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
  return false;
}

export class UnsafeTargetError extends Error {}

/** Resolve the target once and return the address to connect to, so DNS cannot change in between. */
export async function safeTarget(rawUrl: string, allowPrivate: boolean): Promise<{ url: URL; address: string }> {
  if (!URL.canParse(rawUrl)) throw new UnsafeTargetError("Enter a full URL, starting with https://");
  const url = new URL(rawUrl);
  if (url.username || url.password) throw new UnsafeTargetError("The URL must not contain a user name or password");
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) {
    throw new UnsafeTargetError("The URL must start with https://");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const found = isIP(host)
    ? [{ address: host }]
    : await dnsLookup(host, { all: true }).catch(() => {
        throw new UnsafeTargetError(`Could not find ${host}`);
      });
  if (!allowPrivate && !found.every((a) => isPublicAddress(a.address))) {
    throw new UnsafeTargetError("The URL points to a private network address");
  }
  return { url, address: found[0]!.address };
}

async function post(rawUrl: string, body: string, headers: Record<string, string>, allowPrivate: boolean): Promise<number> {
  const { url, address } = await safeTarget(rawUrl, allowPrivate);
  return new Promise((resolve, reject) => {
    const request = (url.protocol === "https:" ? https : http).request(
      url,
      {
        method: "POST",
        headers: { ...headers, "content-length": Buffer.byteLength(body) },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        lookup: (_host, options, done) => {
          const family = isIP(address);
          if (options.all) done(null, [{ address, family }]);
          else done(null, address, family);
        },
      },
      (response) => {
        // The answer's body is never read or stored, and redirects are not followed.
        response.destroy();
        resolve(response.statusCode ?? 0);
      },
    );
    request.on("error", reject);
    request.end(body);
  });
}

interface Claimed {
  id: string;
  body: string;
  attempts: number;
  type: string;
  url: string;
  secret: string;
}

/** Send every delivery that is due. Returns how many were tried. */
export async function deliverOnce(db: Db, allowPrivate: boolean): Promise<number> {
  // Claim first, by moving the next attempt out of reach, then send without holding a lock.
  const claimed = await transaction(db, async (tx) => {
    const { rows } = await tx.query<Claimed>(
      `UPDATE webhook_deliveries d SET next_attempt_at = now() + interval '1 minute', attempts = attempts + 1
       FROM webhook_endpoints e
       WHERE e.id = d.endpoint_id AND d.id IN (
         SELECT id FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= now()
         ORDER BY next_attempt_at LIMIT 20 FOR UPDATE SKIP LOCKED)
       RETURNING d.id, d.body, d.attempts, d.type, e.url, e.secret`,
    );
    return rows;
  });
  await Promise.all(
    claimed.map(async (d) => {
      let status: number | null = null;
      let error: string | null = null;
      try {
        status = await post(
          d.url,
          d.body,
          {
            "content-type": "application/json",
            "user-agent": "RecurPay-Webhooks/1",
            [SIGNATURE_HEADER]: await signWebhook(d.body, d.secret, Math.floor(Date.now() / 1000)),
          },
          allowPrivate,
        );
        if (status < 200 || status > 299) error = `The endpoint answered ${status}`;
      } catch (e) {
        error = e instanceof Error && e.name === "TimeoutError" ? "No answer within 10 seconds" : String((e as Error).message);
      }
      const delay = RETRY_DELAYS[d.attempts - 1];
      await db.query(
        `UPDATE webhook_deliveries SET response_status = $2, error = $3,
           status = $4, delivered_at = CASE WHEN $4 = 'succeeded' THEN now() END,
           next_attempt_at = now() + make_interval(secs => $5) WHERE id = $1`,
        [d.id, status, error, !error ? "succeeded" : delay ? "pending" : "failed", delay ?? 0],
      );
    }),
  );
  return claimed.length;
}
