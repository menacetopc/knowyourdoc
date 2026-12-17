// Instance settings, stored in the settings table and edited in the web GUI.
import { all, q } from "./db.js";
import { setExtraAllowedDomains } from "../../public/pii.js";

export const DEFAULTS = {
  setup_completed: false,
  company_name: "KnowYourDoc",
  base_url: "",
  language: "de",
  require_2fa: false,
  session_hours: 12,
  allowed_domains: [],
  watchlist: [],
  mcp_instructions: "Interne IT-Wissensdatenbank. Nutze kb_search zuerst, dann kb_get_entry für Details. Beim Anlegen von Einträgen immer anonymisieren.",
  update_check: true,
};
const PUBLIC_KEYS = ["company_name", "base_url", "language", "require_2fa", "session_hours", "allowed_domains", "mcp_instructions", "update_check"];

let cache = null;

export async function loadSettings() {
  const rows = await all("SELECT key, value FROM settings");
  cache = { ...DEFAULTS };
  for (const r of rows) cache[r.key] = r.value;
  setExtraAllowedDomains(cache.allowed_domains);
  return cache;
}

export function settings() {
  return cache || { ...DEFAULTS };
}

export async function setSetting(key, value, client) {
  const run = client ? client.query.bind(client) : q;
  await run("INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [key, JSON.stringify(value)]);
  if (cache) cache[key] = value;
  if (key === "allowed_domains") setExtraAllowedDomains(value);
}

export function adminSettings() {
  const s = settings();
  return Object.fromEntries(PUBLIC_KEYS.map((k) => [k, s[k]]));
}

// Validates and normalises a settings update from the admin page.
export function cleanSettings(body) {
  const out = {};
  if (body.company_name !== undefined) out.company_name = String(body.company_name).trim().slice(0, 80) || "KnowYourDoc";
  if (body.base_url !== undefined) {
    const u = String(body.base_url).trim().replace(/\/+$/, "");
    if (u && !/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u)) throw new Error("Die URL muss mit http:// oder https:// beginnen.");
    out.base_url = u;
  }
  if (body.language !== undefined) out.language = ["de", "en"].includes(body.language) ? body.language : "de";
  if (body.require_2fa !== undefined) out.require_2fa = !!body.require_2fa;
  if (body.session_hours !== undefined) out.session_hours = Math.min(Math.max(+body.session_hours || 12, 1), 720);
  if (body.allowed_domains !== undefined) {
    const list = (Array.isArray(body.allowed_domains) ? body.allowed_domains : String(body.allowed_domains).split(/[\s,]+/))
      .map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
      .filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
    out.allowed_domains = [...new Set(list)].slice(0, 500);
  }
  if (body.mcp_instructions !== undefined) out.mcp_instructions = String(body.mcp_instructions).slice(0, 2000);
  if (body.update_check !== undefined) out.update_check = !!body.update_check;
  return out;
}
