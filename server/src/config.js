// Runtime configuration.
// Only the database connection lives outside the web GUI. It comes from environment variables (Docker)
// or from data/config.json, which the web installer or deploy/install.sh writes (Plesk, cPanel, bare metal).
// Everything else (company, users, security policy …) is stored in the database and edited in the browser.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, "data"));
const CONFIG_FILE = path.join(DATA_DIR, "config.json");

function readFileConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch { return {}; }
}

export function writeFileConfig(patch) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const next = { ...readFileConfig(), ...patch };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

function envDatabase() {
  if (process.env.DATABASE_URL) return { connectionString: process.env.DATABASE_URL };
  if (process.env.DB_HOST || process.env.DB_NAME) {
    return {
      host: process.env.DB_HOST || "localhost",
      port: +(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME || "knowyourdoc",
      user: process.env.DB_USER || "knowyourdoc",
      password: process.env.DB_PASSWORD || "",
      ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: process.env.DB_SSL_VERIFY !== "false" } : undefined,
    };
  }
  return null;
}

export function databaseConfig() {
  return envDatabase() || readFileConfig().database || null;
}

export function databaseFromEnv() {
  return !!envDatabase();
}

export const PORT = +(process.env.PORT || 3000);
export const HOST = process.env.HOST || "0.0.0.0";
// Behind a reverse proxy (Docker + Caddy/Traefik/Nginx, Plesk) X-Forwarded-* headers are trusted.
export const TRUST_PROXY = process.env.TRUST_PROXY !== "false";
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
export const REPO = "menacetopc/knowyourdoc";
