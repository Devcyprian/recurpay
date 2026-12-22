import { existsSync, readFileSync, readdirSync } from "node:fs";
import pg from "pg";
import type { Deployment } from "./config.js";

// int8 columns hold ids, seconds and ledgers, all far below 2^53. Amounts are
// numeric and stay strings.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export const openDb = (connectionString: string): Db => new pg.Pool({ connectionString, max: 10 });

export async function transaction<T>(db: Db, run: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Run `job` only if no other process holds the named lock. */
export async function withLock<T>(db: Db, name: string, job: () => Promise<T>): Promise<T | null> {
  const client = await db.connect();
  try {
    const { rows } = await client.query<{ ok: boolean }>("SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS ok", [
      name,
    ]);
    if (!rows[0]!.ok) return null;
    try {
      return await job();
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [name]);
    }
  } finally {
    client.release();
  }
}

const CHAIN_TABLES = "events, plans, subscriptions, charges, refunds, cursors";

export const clearChainTables = (tx: Tx) => tx.query(`TRUNCATE ${CHAIN_TABLES}`);

/** Apply new migrations, and start the chain tables afresh if the contract changed. */
export async function prepareDb(db: Db, { contractId, demo }: Pick<Deployment, "contractId" | "demo">): Promise<void> {
  const dir = [new URL("./migrations/", import.meta.url), new URL("../migrations/", import.meta.url)].find((d) =>
    existsSync(d),
  )!;
  await transaction(db, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('migrate', 0))");
    await tx.query("CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY)");
    const done = new Set((await tx.query<{ name: string }>("SELECT name FROM migrations")).rows.map((r) => r.name));
    for (const name of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      await tx.query(readFileSync(new URL(name, dir), "utf8"));
      await tx.query("INSERT INTO migrations VALUES ($1)", [name]);
    }

    const { rowCount } = await tx.query("SELECT 1 FROM cursors WHERE contract_id = $1", [contractId]);
    if (!rowCount) {
      await clearChainTables(tx);
      await tx.query("INSERT INTO cursors (contract_id) VALUES ($1)", [contractId]);
    }
    for (const plan of demo.plans) {
      await tx.query(
        `INSERT INTO plan_details (contract_id, plan_id, name, description, merchant_name)
         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [contractId, plan.id, plan.name, plan.description, demo.merchantName],
      );
    }
  });
}
