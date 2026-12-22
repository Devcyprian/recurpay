import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { verifyWebhook } from "@recurpay/sdk/webhooks";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { indexOnce, resetIndex } from "../src/indexer.js";
import { RETRY_DELAYS, deliverOnce, isPublicAddress, safeTarget } from "../src/webhooks.js";
import { A, B, CONTRACT, Chain, PRICE, config, freshDb } from "./helpers.js";

let db: Db;
let receiver: Server;
let answer = 200;
const seen: { body: string; signature: string }[] = [];
let url: string;

beforeAll(async () => {
  receiver = createServer((request, response) => {
    let body = "";
    request.on("data", (d) => (body += d));
    request.on("end", () => {
      seen.push({ body, signature: String(request.headers["recurpay-signature"]) });
      response.writeHead(answer, answer === 302 ? { location: "http://localhost:1/" } : {}).end("ignored");
    });
  });
  await new Promise<void>((r) => receiver.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/hook`;
});
beforeEach(async () => {
  await db?.end();
  db = await freshDb();
  seen.length = 0;
  answer = 200;
  await db.query("INSERT INTO webhook_endpoints (merchant, url, secret) VALUES ($1, $2, 'whsec_a')", [A, url]);
});
afterAll(async () => {
  await db.end();
  receiver.close();
});

const chain = () =>
  new Chain().plan(1).plan(2, B).subscribed(1, 1).charged(1, 1).failed(1).refunded(1, PRICE).cancelled(1, false).subscribed(2, 2, B);
const dueNow = () => db.query("UPDATE webhook_deliveries SET next_attempt_at = now()");
const log = async () => (await db.query("SELECT * FROM webhook_deliveries ORDER BY event_id")).rows;

it("sends each of the merchant's own events once, signed", async () => {
  const c = chain();
  await indexOnce(db, c.source(), config.deployment);
  expect(await deliverOnce(db, true)).toBe(5);
  const events = await Promise.all(seen.map((s) => verifyWebhook(s.body, s.signature, "whsec_a")));
  expect(events.map((e) => e.type).sort()).toEqual([
    "charge.failed",
    "charge.succeeded",
    "refund.created",
    "subscription.cancelled",
    "subscription.created",
  ]);
  expect(events.find((e) => e.type === "charge.succeeded")!.data).toMatchObject({
    sub_id: 1,
    plan_id: 1,
    amount: String(PRICE),
    merchant: A,
  });
  expect((await log()).every((d) => d.status === "succeeded" && d.attempts === 1)).toBe(true);

  // Rebuilding the index must not send anything twice.
  await resetIndex(db, CONTRACT);
  await indexOnce(db, c.source(), config.deployment);
  await dueNow();
  expect(await deliverOnce(db, true)).toBe(0);
});

it("retries with growing gaps, then gives up", async () => {
  await indexOnce(db, new Chain().plan(1).subscribed(1, 1).source(), config.deployment);
  answer = 500;
  await deliverOnce(db, true);
  let [d] = await log();
  expect(d).toMatchObject({ status: "pending", attempts: 1, response_status: 500 });
  expect(d.next_attempt_at.getTime()).toBeGreaterThan(Date.now() + 50_000);
  expect(await deliverOnce(db, true)).toBe(0);
  for (let i = 0; i < RETRY_DELAYS.length; i++) {
    await dueNow();
    await deliverOnce(db, true);
  }
  [d] = await log();
  expect(d).toMatchObject({ status: "failed", attempts: RETRY_DELAYS.length + 1 });
  expect(new Set(seen.map((s) => JSON.parse(s.body).id)).size).toBe(1);
});

it("treats a redirect as a failure and does not follow it", async () => {
  await indexOnce(db, new Chain().plan(1).subscribed(1, 1).source(), config.deployment);
  answer = 302;
  await deliverOnce(db, true);
  expect((await log())[0]).toMatchObject({ status: "pending", response_status: 302 });
});

it("two senders at once deliver once", async () => {
  await indexOnce(db, chain().source(), config.deployment);
  const sent = await Promise.all([deliverOnce(db, true), deliverOnce(db, true)]);
  expect(sent[0]! + sent[1]!).toBe(5);
  expect(seen).toHaveLength(5);
});

it("checks the address again when sending", async () => {
  await indexOnce(db, new Chain().plan(1).subscribed(1, 1).source(), config.deployment);
  await deliverOnce(db, false);
  expect(seen).toHaveLength(0);
  expect((await log())[0].status).toBe("pending");
});

describe("private addresses", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.31.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "255.255.255.255",
    "::1",
    "::",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "64:ff9b::7f00:1",
    "2002:7f00:1::",
  ])("blocks %s", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it.each(["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"])("allows %s", (ip) => expect(isPublicAddress(ip)).toBe(true));
  it.each(["http://1.1.1.1/", "https://127.0.0.1/", "https://2130706433/", "https://[::1]/", "https://localhost/", "https://u:p@1.1.1.1/", "ftp://1.1.1.1", "x"])(
    "refuses %s as a target",
    async (target) => expect(safeTarget(target, false)).rejects.toThrow(),
  );
});
