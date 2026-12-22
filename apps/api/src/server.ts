import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import { formatAmount, isWalletAddress } from "@recurpay/sdk";
import type { rpc } from "@stellar/stellar-sdk";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { randomUUID } from "node:crypto";
import { Type, type Static, type TSchema } from "typebox";
import { SESSION_SECS, SignInError, buildChallenge, closeSession, openSession, sessionAddress } from "./auth.js";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { UnsafeTargetError, insertDelivery, newWebhookSecret, safeTarget } from "./webhooks.js";

const COOKIE = "recurpay_session";
/** Average month in seconds: 365.25 days / 12. */
const MONTH_SECS = 2_629_800;
/** The indexer is considered stuck after this long without progress. */
const STALE_SECS = 120;

const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Amount = Type.String({ description: "Amount in the token's smallest unit (7 decimals)" });
const Unix = Type.Number({ description: "Unix seconds" });
const Id = Type.Object({ id: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }) });
const Uuid = Type.Object({ id: Type.String({ pattern: "^[0-9a-f-]{36}$" }) });
const ErrorBody = Type.Object({ error: Type.String() });

const Plan = Type.Object({
  id: Type.Number(),
  merchant: Type.String(),
  merchant_name: Type.String(),
  name: Type.String(),
  description: Type.String(),
  token: Type.String(),
  amount: Amount,
  period_secs: Type.Number(),
  trial_secs: Type.Number(),
  grace_secs: Type.Number(),
  active: Type.Boolean(),
  created_at: Unix,
});
const OwnPlan = Type.Object({ ...Plan.properties, live_subscriptions: Type.Number() });

const Subscription = Type.Object({
  id: Type.Number(),
  plan_id: Type.Number(),
  plan_name: Type.String(),
  merchant_name: Type.String(),
  subscriber: Type.String(),
  merchant: Type.String(),
  token: Type.String(),
  amount: Amount,
  period_secs: Type.Number(),
  grace_secs: Type.Number(),
  status: Type.String(),
  budget_remaining: Amount,
  next_charge_at: Unix,
  past_due_since: Unix,
  cancel_at_period_end: Type.Boolean(),
  charges: Type.Number(),
  total_charged: Amount,
  total_refunded: Amount,
  last_failure: Nullable(Type.String()),
  cancel_reason: Nullable(Type.String()),
  created_at: Unix,
  cancelled_at: Nullable(Unix),
  allowance_expires_ledger: Type.Number({ description: "0 when not known" }),
});

const Payment = Type.Object({
  id: Type.String(),
  kind: Type.Union([Type.Literal("charge"), Type.Literal("refund")]),
  subscription_id: Type.Number(),
  plan_id: Type.Number(),
  plan_name: Type.String(),
  subscriber: Type.String(),
  token: Type.String(),
  amount: Amount,
  status: Type.String(),
  reason: Nullable(Type.String()),
  tx_hash: Type.String(),
  created_at: Unix,
});

const Endpoint = Type.Object({ id: Type.String(), url: Type.String(), created_at: Type.String() });
const Delivery = Type.Object({
  id: Type.String(),
  endpoint_id: Type.String(),
  url: Type.String(),
  event_id: Type.String(),
  type: Type.String(),
  status: Type.String(),
  attempts: Type.Number(),
  response_status: Nullable(Type.Number()),
  error: Nullable(Type.String()),
  created_at: Type.String(),
  next_attempt_at: Type.String(),
  body: Type.String(),
});

const Metrics = Type.Object({
  tokens: Type.Array(
    Type.Object({
      token: Type.String(),
      mrr: Type.String({ description: "Monthly recurring revenue from active subscriptions not set to end" }),
      revenue_30d: Type.String({ description: "Charges minus refunds in the last 30 days" }),
    }),
  ),
  active: Type.Number(),
  trialing: Type.Number(),
  past_due: Type.Number(),
  cancelled: Type.Number(),
});

const Paging = {
  limit: Type.Integer({ minimum: 1, maximum: 200, default: 50 }),
  offset: Type.Integer({ minimum: 0, maximum: 1_000_000, default: 0 }),
};

const SUB_COLUMNS = `s.id, s.plan_id, COALESCE(d.name, 'Plan ' || s.plan_id) AS plan_name,
  COALESCE(d.merchant_name, '') AS merchant_name, s.subscriber, s.merchant, s.token, s.amount, s.period_secs,
  s.grace_secs, s.status, s.budget_remaining, s.next_charge_at, s.past_due_since, s.cancel_at_period_end, s.charges,
  s.total_charged, s.total_refunded, s.last_failure, s.cancel_reason, s.created_at, s.cancelled_at`;

const PLAN_COLUMNS = `p.*, COALESCE(d.name, 'Plan ' || p.id) AS name, COALESCE(d.description, '') AS description,
  COALESCE(d.merchant_name, '') AS merchant_name`;

/** Charges and refunds as one list. $1 is the contract id. */
const PAYMENTS = `
  SELECT x.*, x.sub_id AS subscription_id, COALESCE(d.name, 'Plan ' || x.plan_id) AS plan_name FROM (
    SELECT id, 'charge' AS kind, sub_id, plan_id, merchant, subscriber, token, amount, status, reason, tx_hash, created_at
    FROM charges
    UNION ALL
    SELECT id, 'refund', sub_id, plan_id, merchant, subscriber, token, amount, 'succeeded', NULL, tx_hash, created_at
    FROM refunds
  ) x LEFT JOIN plan_details d ON d.plan_id = x.plan_id AND d.contract_id = $1`;

/** Quote a CSV cell, and stop spreadsheets from running text as a formula. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export interface ServerDeps {
  config: Config;
  db: Db;
  accounts: Pick<rpc.Server, "getAccountEntry">;
}

export async function buildServer({ config, db, accounts }: ServerDeps) {
  const { deployment } = config;
  const contractId = deployment.contractId;
  const web = new URL(config.webOrigin);
  const auth = {
    server: config.auth,
    homeDomain: web.host,
    networkPassphrase: deployment.networkPassphrase,
    accounts,
  };

  const app = Fastify({
    logger: process.env.NODE_ENV === "test" ? false : { level: "info", redact: ["req.headers.cookie"] },
    trustProxy: config.trustProxy,
    bodyLimit: 64 * 1024,
  }).withTypeProvider<TypeBoxTypeProvider>();

  await app.register(cookie);
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(swagger, {
    openapi: {
      info: {
        title: "RecurPay API",
        version: "0.1.0",
        description: "Token subscriptions on Stellar. Testnet, unaudited.",
        license: { name: "MIT" },
      },
      components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: COOKIE } } },
    },
  });

  app.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, request, reply) => {
    if (error instanceof SignInError) return reply.code(401).send({ error: error.message });
    if (error instanceof UnsafeTargetError) return reply.code(400).send({ error: error.message });
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? "Something went wrong on our side" : error.message });
  });
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: "Not found" }));

  const signedIn = async (request: FastifyRequest, reply: FastifyReply) => {
    const address = await sessionAddress(db, request.cookies[COOKIE]);
    if (!address) return reply.code(401).send({ error: "Sign in with your wallet first" });
    request.address = address;
  };
  const priv = (summary: string, tag: string) => ({
    summary,
    tags: [tag],
    security: [{ session: [] }],
  });

  // ---- status ----

  app.get(
    "/health",
    { schema: { summary: "The process is up", tags: ["Status"], response: { 200: Type.Object({ ok: Type.Boolean() }) } } },
    () => ({ ok: true }),
  );

  app.get(
    "/ready",
    {
      schema: {
        summary: "The database answers and the indexer is keeping up",
        tags: ["Status"],
        response: {
          200: Type.Object({ ok: Type.Boolean(), ledger: Type.Number(), ledger_time: Unix }),
          503: ErrorBody,
        },
      },
    },
    async (_request, reply) => {
      const { rows } = await db.query<{ ledger: number; ledger_time: number; age: number }>(
        `SELECT ledger, ledger_time, extract(epoch FROM now())::bigint - ledger_time AS age FROM cursors WHERE contract_id = $1`,
        [contractId],
      );
      const at = rows[0];
      if (!at || at.age > STALE_SECS) return reply.code(503).send({ error: "The indexer is behind" });
      return { ok: true, ledger: at.ledger, ledger_time: at.ledger_time };
    },
  );

  // ---- sign-in ----

  app.get(
    "/v1/auth/challenge",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        summary: "Get a transaction to sign. It can never be submitted to the network",
        tags: ["Sign-in"],
        querystring: Type.Object({ address: Type.String() }),
        response: { 200: Type.Object({ transaction: Type.String(), network_passphrase: Type.String() }), 400: ErrorBody },
      },
    },
    async (request, reply) => {
      const { address } = request.query;
      if (!isWalletAddress(address) || !address.startsWith("G")) {
        return reply.code(400).send({ error: "Signing in needs a classic account address (G...)" });
      }
      return { transaction: buildChallenge(auth, address), network_passphrase: deployment.networkPassphrase };
    },
  );

  app.post(
    "/v1/auth/session",
    {
      config: { rateLimit: { max: 30, timeWindow: "1 minute" } },
      schema: {
        summary: "Exchange a signed challenge for a session cookie",
        tags: ["Sign-in"],
        body: Type.Object({ transaction: Type.String() }),
        response: { 200: Type.Object({ address: Type.String() }), 401: ErrorBody },
      },
    },
    async (request, reply) => {
      const { token, address } = await openSession(db, auth, request.body.transaction);
      reply.setCookie(COOKIE, token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: web.protocol === "https:",
        maxAge: SESSION_SECS,
      });
      return { address };
    },
  );

  app.get(
    "/v1/auth/session",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Who is signed in", "Sign-in"),
        response: { 200: Type.Object({ address: Type.String() }), 401: ErrorBody },
      },
    },
    (request) => ({ address: request.address }),
  );

  app.delete(
    "/v1/auth/session",
    { schema: { summary: "Sign out", tags: ["Sign-in"], response: { 204: Type.Null() } } },
    async (request, reply) => {
      const token = request.cookies[COOKIE];
      if (token) await closeSession(db, token);
      return reply.clearCookie(COOKIE, { path: "/" }).code(204).send(null);
    },
  );

  // ---- plans ----

  app.get(
    "/v1/plans",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Your plans", "Plans"),
        response: { 200: Type.Object({ data: Type.Array(OwnPlan) }), 401: ErrorBody },
      },
    },
    async (request) => {
      const { rows } = await db.query<Static<typeof OwnPlan>>(
        `SELECT ${PLAN_COLUMNS},
           (SELECT count(*) FROM subscriptions s WHERE s.plan_id = p.id AND s.status <> 'cancelled') AS live_subscriptions
         FROM plans p LEFT JOIN plan_details d ON d.plan_id = p.id AND d.contract_id = $1
         WHERE p.merchant = $2 ORDER BY p.id DESC`,
        [contractId, request.address],
      );
      return { data: rows };
    },
  );

  app.get(
    "/v1/plans/:id",
    { schema: { summary: "One plan. Public", tags: ["Plans"], params: Id, response: { 200: Plan, 404: ErrorBody } } },
    async (request, reply) => {
      const { rows } = await db.query<Static<typeof Plan>>(
        `SELECT ${PLAN_COLUMNS} FROM plans p
         LEFT JOIN plan_details d ON d.plan_id = p.id AND d.contract_id = $1 WHERE p.id = $2`,
        [contractId, request.params.id],
      );
      return rows[0] ?? reply.code(404).send({ error: "This plan does not exist" });
    },
  );

  app.patch(
    "/v1/plans/:id",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Name one of your plans. Names are kept off chain", "Plans"),
        params: Id,
        body: Type.Object({
          name: Type.String({ minLength: 1, maxLength: 60, pattern: "\\S" }),
          description: Type.String({ maxLength: 280, default: "" }),
          merchant_name: Type.String({ maxLength: 60, default: "" }),
        }),
        response: { 204: Type.Null(), 401: ErrorBody, 404: ErrorBody },
      },
    },
    async (request, reply) => {
      const { name, description, merchant_name } = request.body;
      const { rowCount } = await db.query(
        `INSERT INTO plan_details (contract_id, plan_id, name, description, merchant_name)
         SELECT $1, id, $3, $4, $5 FROM plans WHERE id = $2 AND merchant = $6
         ON CONFLICT (contract_id, plan_id) DO UPDATE
           SET name = excluded.name, description = excluded.description, merchant_name = excluded.merchant_name`,
        [contractId, request.params.id, name.trim(), description.trim(), merchant_name.trim(), request.address],
      );
      if (!rowCount) return reply.code(404).send({ error: "This is not one of your plans" });
      return reply.code(204).send(null);
    },
  );

  // ---- subscriptions ----

  app.get(
    "/v1/subscriptions",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Subscriptions where you are the merchant or the subscriber", "Subscriptions"),
        querystring: Type.Object({
          role: Type.Union([Type.Literal("merchant"), Type.Literal("subscriber")], { default: "merchant" }),
          status: Type.Optional(
            Type.Union(["trialing", "active", "past_due", "cancelled"].map((s) => Type.Literal(s))),
          ),
          plan: Type.Optional(Type.Integer({ minimum: 1 })),
          ...Paging,
        }),
        response: { 200: Type.Object({ data: Type.Array(Subscription), total: Type.Number() }), 401: ErrorBody },
      },
    },
    async (request) => {
      const { role, status, plan, limit, offset } = request.query;
      const { rows } = await db.query<Static<typeof Subscription> & { total: number }>(
        `SELECT ${SUB_COLUMNS}, count(*) OVER () AS total,
           (SELECT max(o.live_until) FROM subscriptions o WHERE o.subscriber = s.subscriber AND o.token = s.token)
             AS allowance_expires_ledger
         FROM subscriptions s LEFT JOIN plan_details d ON d.plan_id = s.plan_id AND d.contract_id = $1
         WHERE s.${role} = $2 AND ($3::text IS NULL OR s.status = $3) AND ($4::bigint IS NULL OR s.plan_id = $4)
         ORDER BY (s.status = 'cancelled'), s.id DESC LIMIT $5 OFFSET $6`,
        [contractId, request.address, status ?? null, plan ?? null, limit, offset],
      );
      return { data: rows, total: rows[0]?.total ?? 0 };
    },
  );

  // ---- payments ----

  const PaymentQuery = {
    role: Type.Union([Type.Literal("merchant"), Type.Literal("subscriber")], { default: "merchant" }),
    subscription: Type.Optional(Type.Integer({ minimum: 1 })),
    status: Type.Optional(Type.Union([Type.Literal("succeeded"), Type.Literal("failed")])),
  };

  app.get(
    "/v1/charges",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Charges, failed charges and refunds, newest first", "Payments"),
        querystring: Type.Object({ ...PaymentQuery, ...Paging }),
        response: { 200: Type.Object({ data: Type.Array(Payment), total: Type.Number() }), 401: ErrorBody },
      },
    },
    async (request) => {
      const { role, subscription, status, limit, offset } = request.query;
      const { rows } = await db.query<Static<typeof Payment> & { total: number }>(
        `SELECT *, count(*) OVER () AS total FROM (${PAYMENTS}) y
         WHERE ${role} = $2 AND ($3::bigint IS NULL OR sub_id = $3) AND ($4::text IS NULL OR status = $4)
         ORDER BY id DESC LIMIT $5 OFFSET $6`,
        [contractId, request.address, subscription ?? null, status ?? null, limit, offset],
      );
      return { data: rows, total: rows[0]?.total ?? 0 };
    },
  );

  app.get(
    "/v1/charges.csv",
    {
      preHandler: signedIn,
      schema: { ...priv("All payments to you as CSV", "Payments"), produces: ["text/csv"] },
    },
    async (request, reply) => {
      const { rows } = await db.query<Static<typeof Payment>>(
        `SELECT * FROM (${PAYMENTS}) y WHERE merchant = $2 ORDER BY id DESC`,
        [contractId, request.address],
      );
      const code = (token: string) => deployment.tokens.find((t) => t.contractId === token)?.code ?? token;
      const lines = [
        ["date", "type", "status", "reason", "amount", "token", "plan", "subscription", "subscriber", "transaction"],
        ...rows.map((r) => [
          new Date(r.created_at * 1000).toISOString(),
          r.kind,
          r.status,
          r.reason,
          formatAmount(BigInt(r.amount), 7),
          code(r.token),
          r.plan_name,
          r.subscription_id,
          r.subscriber,
          r.tx_hash,
        ]),
      ];
      return reply
        .type("text/csv; charset=utf-8")
        .header("content-disposition", 'attachment; filename="recurpay-payments.csv"')
        .send(lines.map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n");
    },
  );

  // ---- metrics ----

  app.get(
    "/v1/metrics/mrr",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Monthly recurring revenue and subscriber counts, from indexed events", "Metrics"),
        response: { 200: Metrics, 401: ErrorBody },
      },
    },
    async (request) => {
      const me = [request.address];
      const [mrr, revenue, counts] = await Promise.all([
        db.query<{ token: string; mrr: string }>(
          `SELECT token, sum(div(amount * ${MONTH_SECS}, period_secs)) AS mrr FROM subscriptions
           WHERE merchant = $1 AND status = 'active' AND NOT cancel_at_period_end GROUP BY token`,
          me,
        ),
        db.query<{ token: string; revenue: string }>(
          `SELECT token, sum(amount) AS revenue FROM (
             SELECT token, amount, created_at FROM charges WHERE merchant = $1 AND status = 'succeeded'
             UNION ALL SELECT token, -amount, created_at FROM refunds WHERE merchant = $1) x
           WHERE created_at > (SELECT max(ledger_time) FROM cursors) - 30 * 86400 GROUP BY token`,
          me,
        ),
        db.query<{ status: string; count: number }>(
          "SELECT status, count(*) AS count FROM subscriptions WHERE merchant = $1 GROUP BY status",
          me,
        ),
      ]);
      const tokens = [...new Set([...mrr.rows, ...revenue.rows].map((r) => r.token))].sort();
      const count = (status: string) => counts.rows.find((r) => r.status === status)?.count ?? 0;
      return {
        tokens: tokens.map((token) => ({
          token,
          mrr: mrr.rows.find((r) => r.token === token)?.mrr ?? "0",
          revenue_30d: revenue.rows.find((r) => r.token === token)?.revenue ?? "0",
        })),
        active: count("active"),
        trialing: count("trialing"),
        past_due: count("past_due"),
        cancelled: count("cancelled"),
      };
    },
  );

  // ---- webhooks ----

  app.get(
    "/v1/webhooks",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Your webhook endpoints", "Webhooks"),
        response: { 200: Type.Object({ data: Type.Array(Endpoint) }), 401: ErrorBody },
      },
    },
    async (request) => {
      const { rows } = await db.query<{ id: string; url: string; created_at: Date }>(
        "SELECT id, url, created_at FROM webhook_endpoints WHERE merchant = $1 ORDER BY created_at",
        [request.address],
      );
      return { data: rows.map((r) => ({ ...r, created_at: r.created_at.toISOString() })) };
    },
  );

  app.post(
    "/v1/webhooks",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Add an endpoint. The signing secret is shown only in this answer", "Webhooks"),
        body: Type.Object({ url: Type.String({ maxLength: 500 }) }),
        response: {
          201: Type.Object({ id: Type.String(), url: Type.String(), secret: Type.String() }),
          400: ErrorBody,
          401: ErrorBody,
        },
      },
    },
    async (request, reply) => {
      const { url } = await safeTarget(request.body.url, config.webhookAllowPrivate);
      const secret = newWebhookSecret();
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO webhook_endpoints (merchant, url, secret)
         SELECT $1, $2, $3 WHERE (SELECT count(*) FROM webhook_endpoints WHERE merchant = $1) < 10 RETURNING id`,
        [request.address, url.href, secret],
      );
      if (!rows[0]) return reply.code(400).send({ error: "You can have at most 10 endpoints" });
      return reply.code(201).send({ id: rows[0].id, url: url.href, secret });
    },
  );

  app.delete(
    "/v1/webhooks/:id",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Remove an endpoint and its delivery log", "Webhooks"),
        params: Uuid,
        response: { 204: Type.Null(), 401: ErrorBody, 404: ErrorBody },
      },
    },
    async (request, reply) => {
      const { rowCount } = await db.query("DELETE FROM webhook_endpoints WHERE id = $1 AND merchant = $2", [
        request.params.id,
        request.address,
      ]);
      if (!rowCount) return reply.code(404).send({ error: "This is not one of your endpoints" });
      return reply.code(204).send(null);
    },
  );

  app.post(
    "/v1/webhooks/:id/test",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Send a ping to an endpoint", "Webhooks"),
        params: Uuid,
        response: { 202: Type.Object({ ok: Type.Boolean() }), 401: ErrorBody, 404: ErrorBody },
      },
    },
    async (request, reply) => {
      const { rowCount } = await db.query("SELECT 1 FROM webhook_endpoints WHERE id = $1 AND merchant = $2", [
        request.params.id,
        request.address,
      ]);
      if (!rowCount) return reply.code(404).send({ error: "This is not one of your endpoints" });
      await insertDelivery(db, request.params.id, {
        id: `ping_${randomUUID()}`,
        type: "ping",
        created: Math.floor(Date.now() / 1000),
        data: { message: "Your RecurPay webhook works." },
      });
      return reply.code(202).send({ ok: true });
    },
  );

  app.get(
    "/v1/webhooks/deliveries",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Delivery log, newest first", "Webhooks"),
        querystring: Type.Object(Paging),
        response: { 200: Type.Object({ data: Type.Array(Delivery), total: Type.Number() }), 401: ErrorBody },
      },
    },
    async (request) => {
      const { rows } = await db.query(
        `SELECT d.*, e.url, count(*) OVER () AS total FROM webhook_deliveries d
         JOIN webhook_endpoints e ON e.id = d.endpoint_id
         WHERE e.merchant = $1 ORDER BY d.created_at DESC, d.id LIMIT $2 OFFSET $3`,
        [request.address, request.query.limit, request.query.offset],
      );
      return {
        data: rows.map((r) => ({
          ...r,
          created_at: r.created_at.toISOString(),
          next_attempt_at: r.next_attempt_at.toISOString(),
        })),
        total: rows[0]?.total ?? 0,
      };
    },
  );

  app.post(
    "/v1/webhooks/deliveries/:id/resend",
    {
      preHandler: signedIn,
      schema: {
        ...priv("Send a delivery again now, with fresh retries", "Webhooks"),
        params: Uuid,
        response: { 202: Type.Object({ ok: Type.Boolean() }), 401: ErrorBody, 404: ErrorBody },
      },
    },
    async (request, reply) => {
      const { rowCount } = await db.query(
        `UPDATE webhook_deliveries d SET status = 'pending', attempts = 0, next_attempt_at = now()
         FROM webhook_endpoints e WHERE d.id = $1 AND e.id = d.endpoint_id AND e.merchant = $2`,
        [request.params.id, request.address],
      );
      if (!rowCount) return reply.code(404).send({ error: "This is not one of your deliveries" });
      return reply.code(202).send({ ok: true });
    },
  );

  app.get("/openapi.json", { schema: { hide: true } }, () => app.swagger());

  await app.ready();
  return app;
}

declare module "fastify" {
  interface FastifyRequest {
    /** Set by the sign-in check. */
    address: string;
  }
}
