// Sessions, API tokens and role checks.
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { getConnInfo } from "@hono/node-server/conninfo";
import { one, q } from "./db.js";
import { randomToken, sha256 } from "./security.js";
import { settings } from "./settings.js";
import { TRUST_PROXY } from "./config.js";

export const COOKIE = "kyd_session";
const ROLE_RANK = { reader: 0, editor: 1, admin: 2 };

export function clientIp(c) {
  if (TRUST_PROXY) {
    const xf = c.req.header("x-forwarded-for");
    if (xf) return xf.split(",")[0].trim();
    const xr = c.req.header("x-real-ip");
    if (xr) return xr.trim();
  }
  try { return getConnInfo(c).remote.address || "unknown"; } catch { return "unknown"; }
}

export function isHttps(c) {
  if (TRUST_PROXY && (c.req.header("x-forwarded-proto") || "").split(",")[0].trim() === "https") return true;
  return new URL(c.req.url).protocol === "https:";
}

export async function createSession(c, userId, { pending2fa = false } = {}) {
  const token = randomToken(32);
  const hours = pending2fa ? 0.25 : settings().session_hours || 12;
  const expires = new Date(Date.now() + hours * 3600_000);
  await q("INSERT INTO sessions (id, user_id, pending_2fa, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5,$6)",
    [sha256(token), userId, pending2fa, clientIp(c), (c.req.header("user-agent") || "").slice(0, 300), expires]);
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Lax", secure: isHttps(c), path: "/", expires });
  // Housekeeping: drop expired sessions now and then
  if (Math.random() < 0.05) q("DELETE FROM sessions WHERE expires_at < now()").catch(() => {});
}

export async function destroySession(c) {
  const token = getCookie(c, COOKIE);
  if (token) await q("DELETE FROM sessions WHERE id=$1", [sha256(token)]);
  deleteCookie(c, COOKIE, { path: "/" });
}

const USER_COLS = "u.id, u.email, u.name, u.role, u.totp_enabled, u.active";

export async function sessionUser(c) {
  const token = getCookie(c, COOKIE);
  if (!token || token.length > 100) return null;
  const row = await one(`SELECT ${USER_COLS}, s.pending_2fa, s.id AS sid FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id=$1 AND s.expires_at > now()`, [sha256(token)]);
  if (!row || !row.active) return null;
  return row;
}

export async function tokenUser(c) {
  const h = c.req.header("authorization") || "";
  const m = h.match(/^Bearer\s+(kyd_[A-Za-z0-9_-]{20,100})$/);
  if (!m) return null;
  const row = await one(`SELECT ${USER_COLS}, t.id AS token_id, t.can_write FROM api_tokens t JOIN users u ON u.id = t.user_id
    WHERE t.token_hash=$1`, [sha256(m[1])]);
  if (!row || !row.active) return null;
  q("UPDATE api_tokens SET last_used=now() WHERE id=$1", [row.token_id]).catch(() => {});
  // A token never has more rights than its user, and a read-only token is treated as reader.
  if (!row.can_write) row.role = "reader";
  return row;
}

export const can = (user, role) => !!user && ROLE_RANK[user.role] >= ROLE_RANK[role];

// Middleware for /api/*: requires a full session (2FA done) and blocks cross-site writes.
// `enrolling` lets a user without MFA reach their own account pages when MFA is mandatory.
export function requireUser(minRole = "reader", { enrolling = false } = {}) {
  return async (c, next) => {
    const user = c.get("user");
    if (!user || user.pending_2fa) return c.json({ error: "Nicht angemeldet." }, 401);
    if (!enrolling && !user.token_id && settings().require_2fa && !user.totp_enabled)
      return c.json({ error: "Bitte richte zuerst MFA für dein Konto ein.", code: "2fa_required" }, 403);
    if (!can(user, minRole)) return c.json({ error: "Dafür fehlen dir die Rechte." }, 403);
    await next();
  };
}
