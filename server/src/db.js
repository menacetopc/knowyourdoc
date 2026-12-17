// PostgreSQL connection and migrations.
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { ROOT, databaseConfig } from "./config.js";

const MIGRATIONS_DIR = path.join(ROOT, "server", "migrations");
let pool = null;

export function getPool() {
  return pool;
}

export async function connect(cfg = databaseConfig()) {
  if (!cfg) return null;
  const next = new pg.Pool({ ...cfg, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000 });
  next.on("error", (e) => console.error("[db] idle client error:", e.message));
  await next.query("SELECT 1");
  if (pool) await pool.end().catch(() => {});
  pool = next;
  return pool;
}

// Opens a throwaway connection to check credentials entered in the installer.
export async function testConnection(cfg) {
  const client = new pg.Client({ ...cfg, connectionTimeoutMillis: 8_000 });
  await client.connect();
  try {
    const { rows } = await client.query("SHOW server_version_num");
    const v = +rows[0].server_version_num;
    if (v < 130000) throw new Error("PostgreSQL 13 oder neuer wird benötigt.");
    return v;
  } finally {
    await client.end().catch(() => {});
  }
}

export async function migrate(p = pool) {
  const client = await p.connect();
  try {
    await client.query("SELECT pg_advisory_lock(424242)");
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const { rows } = await client.query("SELECT name FROM schema_migrations");
    const done = new Set(rows.map((r) => r.name));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [f]);
        await client.query("COMMIT");
        console.log(`[db] migration applied: ${f}`);
      } catch (e) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${f} fehlgeschlagen: ${e.message}`);
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(424242)").catch(() => {});
    client.release();
  }
}

export const q = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
export const all = async (text, params) => (await pool.query(text, params)).rows;

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const r = await fn(client);
    await client.query("COMMIT");
    return r;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
