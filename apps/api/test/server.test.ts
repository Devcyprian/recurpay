import { Keypair, TransactionBuilder, type rpc } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { indexOnce } from "../src/indexer.js";
import { buildServer, csvCell } from "../src/server.js";
import { deliverOnce } from "../src/webhooks.js";
import { A, ALICE, B, Chain, MONTH, PASSPHRASE, PRICE, alice, config, freshDb, merchantA, merchantB } from "./helpers.js";

let db: Db;
let app: FastifyInstance;
let master = 1;
const accounts = {
  getAccountEntry: async (address: string) => {
    if (master === 1) throw new Error("Account not found");
    return { thresholds: { toBytes: () => new Uint8Array([master, 0, 1, 1]) }, signers: [], address };
  },
} as unknown as Pick<rpc.Server, "getAccountEntry">;

const sign = (xdr: string, key: Keypair) => {
  const tx = TransactionBuilder.fromXDR(xdr, PASSPHRASE);
  tx.sign(key);
  return tx.toXDR();
};
const challenge = async (address: string) =>
  (await app.inject(`/v1/auth/challenge?address=${address}`)).json().transaction as string;
const open = (transaction: string) => app.inject({ method: "POST", url: "/v1/auth/session", payload: { transaction } });
async function signIn(key: Keypair) {
  const response = await open(sign(await challenge(key.publicKey()), key));
  expect(response.statusCode).toBe(200);
  return { recurpay_session: response.cookies[0]!.value };
}

let a: Record<string, string>;
let b: Record<string, string>;

beforeAll(async () => {
  db = await freshDb();
  app = (await buildServer({ config, db, accounts })) as unknown as FastifyInstance;
  const c = new Chain().plan(1).plan(2, B).subscribed(1, 1).charged(1, 1).subscribed(2, 2, B).charged(2, 1, B);
  c.refunded(1, PRICE / 4n);
  await indexOnce(db, c.source(), config.deployment);
  a = await signIn(merchantA);
  b = await signIn(merchantB);
});
afterAll(async () => {
  await app.close();
  await db.end();
});

describe("sign-in", () => {
  it("sets a cookie scripts cannot read", async () => {
    const response = await open(sign(await challenge(ALICE), alice));
    expect(response.cookies[0]).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
  });
  it("refuses an unsigned challenge, the wrong signer and a second use", async () => {
    const tx = await challenge(ALICE);
    expect((await open(tx)).statusCode).toBe(401);
    expect((await open(sign(tx, merchantA))).statusCode).toBe(401);
    expect((await open(sign(tx, alice))).statusCode).toBe(200);
    expect((await open(sign(tx, alice))).statusCode).toBe(401);
    expect((await open("junk")).statusCode).toBe(401);
  });
  it("refuses a challenge we did not issue", async () => {
    const { WebAuth } = await import("@stellar/stellar-sdk");
    const fake = WebAuth.buildChallengeTx(Keypair.random(), ALICE, "localhost:3000", 300, PASSPHRASE, "localhost:3000");
    expect((await open(sign(fake, alice))).statusCode).toBe(401);
  });
  it("refuses a master key that was disabled on the account", async () => {
    master = 0;
    const response = await open(sign(await challenge(ALICE), alice));
    master = 1;
    expect(response.statusCode).toBe(401);
  });
  it("needs a valid address", async () => {
    expect((await app.inject("/v1/auth/challenge?address=nope")).statusCode).toBe(400);
  });
  it("signs out", async () => {
    const cookies = await signIn(alice);
    expect((await app.inject({ url: "/v1/auth/session", cookies })).json()).toEqual({ address: ALICE });
    await app.inject({ method: "DELETE", url: "/v1/auth/session", cookies });
    expect((await app.inject({ url: "/v1/auth/session", cookies })).statusCode).toBe(401);
  });
});

describe("merchant isolation", () => {
  it.each(["/v1/plans", "/v1/subscriptions", "/v1/charges", "/v1/charges.csv", "/v1/webhooks", "/v1/webhooks/deliveries", "/v1/metrics/mrr"])(
    "%s needs a session",
    async (url) => expect((await app.inject(url)).statusCode).toBe(401),
  );
  it("shows each merchant only their own records", async () => {
    for (const [cookies, me, plan] of [
      [a, A, 1],
      [b, B, 2],
    ] as const) {
      const plans = (await app.inject({ url: "/v1/plans", cookies })).json().data;
      expect(plans.map((p: { id: number }) => p.id)).toEqual([plan]);
      const subs = (await app.inject({ url: "/v1/subscriptions", cookies })).json();
      expect(subs).toMatchObject({ total: 1, data: [{ id: plan, merchant: me }] });
      const charges = (await app.inject({ url: "/v1/charges", cookies })).json().data;
      expect(new Set(charges.map((c: { plan_id: number }) => c.plan_id))).toEqual(new Set([plan]));
      expect((await app.inject({ url: `/v1/charges?subscription=${3 - plan}`, cookies })).json().total).toBe(0);
    }
  });
  it("lets a subscriber see their own side", async () => {
    const cookies = await signIn(alice);
    const mine = (await app.inject({ url: "/v1/subscriptions?role=subscriber", cookies })).json();
    expect(mine.total).toBe(2);
    expect(mine.data[0].allowance_expires_ledger).toBe(5000);
    expect((await app.inject({ url: "/v1/subscriptions", cookies })).json().total).toBe(0);
  });
  it("lets only the owner name a plan", async () => {
    const rename = (cookies: Record<string, string>, id: number) =>
      app.inject({ method: "PATCH", url: `/v1/plans/${id}`, cookies, payload: { name: "Gold", description: "", merchant_name: "" } });
    expect((await rename(a, 2)).statusCode).toBe(404);
    expect((await rename(b, 2)).statusCode).toBe(204);
    expect((await app.inject("/v1/plans/2")).json().name).toBe("Gold");
  });
  it("keeps webhook endpoints apart", async () => {
    const made = await app.inject({ method: "POST", url: "/v1/webhooks", cookies: a, payload: { url: "http://127.0.0.1:1/x" } });
    const { id, secret } = made.json();
    expect(secret).toMatch(/^whsec_/);
    expect((await app.inject({ url: "/v1/webhooks", cookies: b })).json().data).toEqual([]);
    expect(JSON.stringify((await app.inject({ url: "/v1/webhooks", cookies: a })).json())).not.toContain(secret);
    expect((await app.inject({ method: "POST", url: `/v1/webhooks/${id}/test`, cookies: b })).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: `/v1/webhooks/${id}/test`, cookies: a })).statusCode).toBe(202);
    await deliverOnce(db, true);
    const [delivery] = (await app.inject({ url: "/v1/webhooks/deliveries", cookies: a })).json().data;
    expect(delivery).toMatchObject({ type: "ping", status: "pending", attempts: 1 });
    const resend = (cookies: Record<string, string>) =>
      app.inject({ method: "POST", url: `/v1/webhooks/deliveries/${delivery.id}/resend`, cookies });
    expect((await resend(b)).statusCode).toBe(404);
    expect((await resend(a)).statusCode).toBe(202);
    expect((await app.inject({ url: "/v1/webhooks/deliveries", cookies: a })).json().data[0].attempts).toBe(0);
    expect((await app.inject({ method: "DELETE", url: `/v1/webhooks/${id}`, cookies: b })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/v1/webhooks/${id}`, cookies: a })).statusCode).toBe(204);
  });
});

it("works out recurring revenue from events", async () => {
  const metrics = (await app.inject({ url: "/v1/metrics/mrr", cookies: a })).json();
  expect(metrics).toMatchObject({ active: 1, trialing: 0, past_due: 0, cancelled: 0 });
  expect(metrics.tokens).toMatchObject([
    { mrr: String((PRICE * 2_629_800n) / BigInt(MONTH)), revenue_30d: String((PRICE * 3n) / 4n) },
  ]);
});

it("exports CSV that a spreadsheet can open safely", async () => {
  const response = await app.inject({ url: "/v1/charges.csv", cookies: a });
  expect(response.headers["content-type"]).toContain("text/csv");
  const lines = response.body.trim().split("\r\n");
  expect(lines).toHaveLength(3);
  expect(lines[1]).toContain('refund,succeeded,,2.50,USDC,"\'=Plan, one",1');
  expect(csvCell('a"b')).toBe('"a""b"');
});

it("serves health and an OpenAPI document covering every route", async () => {
  expect((await app.inject("/health")).json()).toEqual({ ok: true });
  expect((await app.inject("/ready")).statusCode).toBe(200);
  const { paths } = (await app.inject("/openapi.json")).json();
  for (const path of ["/v1/plans", "/v1/subscriptions", "/v1/charges", "/v1/webhooks", "/v1/metrics/mrr", "/health", "/ready"]) {
    expect(paths).toHaveProperty([path]);
  }
  expect((await app.inject("/v1/plans/99")).statusCode).toBe(404);
  expect((await app.inject("/nope")).json()).toEqual({ error: "Not found" });
});
