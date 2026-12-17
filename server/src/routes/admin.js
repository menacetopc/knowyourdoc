// Admin area: instance settings, users, audit log, update check.
import { Hono } from "hono";
import { one, all, q } from "../db.js";
import { randomToken, sha256 } from "../security.js";
import { requireUser } from "../auth.js";
import { adminSettings, cleanSettings, setSetting, settings } from "../settings.js";
import { audit } from "../audit.js";
import { VERSION, REPO } from "../config.js";

export const admin = new Hono();
admin.use("*", requireUser("admin"));

admin.get("/settings", (c) => c.json(adminSettings()));
admin.put("/settings", async (c) => {
  let clean;
  try { clean = cleanSettings(await c.req.json().catch(() => ({}))); } catch (e) { return c.json({ error: e.message }, 400); }
  for (const [k, v] of Object.entries(clean)) await setSetting(k, v);
  audit(c, "settings_changed", null, { keys: Object.keys(clean) });
  return c.json(adminSettings());
});

const ROLES = ["admin", "editor", "reader"];
const inviteLink = (c, token) => `${settings().base_url || new URL(c.req.url).origin}/login#invite=${token}`;

async function newInvite(userId) {
  const token = randomToken(24);
  await q("UPDATE users SET invite_hash=$1, invite_expires=now() + interval '7 days' WHERE id=$2", [sha256(token), userId]);
  return token;
}

admin.get("/users", async (c) => c.json(await all(`SELECT id, email, name, role, active, totp_enabled, last_login, created_at,
  (password_hash IS NULL) AS invited, (locked_until > now()) AS locked FROM users ORDER BY lower(email)`)));

admin.post("/users", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return c.json({ error: "Bitte eine gültige E-Mail-Adresse eingeben." }, 400);
  const role = ROLES.includes(body.role) ? body.role : "editor";
  if (await one("SELECT id FROM users WHERE email=$1", [email])) return c.json({ error: "Diese E-Mail gibt es schon." }, 409);
  const u = await one("INSERT INTO users (email, name, role) VALUES ($1,$2,$3) RETURNING id", [email, String(body.name || "").trim().slice(0, 100), role]);
  const token = await newInvite(u.id);
  audit(c, "user_invited", `user:${u.id}`, { email, role });
  return c.json({ id: u.id, link: inviteLink(c, token) }, 201);
});

async function adminsLeft(exceptId) {
  return (await one("SELECT COUNT(*)::int AS n FROM users WHERE role='admin' AND active AND id<>$1", [exceptId])).n;
}

admin.put("/users/:id", async (c) => {
  const id = +c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const u = await one("SELECT * FROM users WHERE id=$1", [id]);
  if (!u) return c.json({ error: "Nicht gefunden" }, 404);
  const role = ROLES.includes(body.role) ? body.role : u.role;
  const active = body.active === undefined ? u.active : !!body.active;
  if (u.role === "admin" && (role !== "admin" || !active) && !(await adminsLeft(id))) return c.json({ error: "Es muss mindestens ein aktiver Admin bleiben." }, 400);
  await q("UPDATE users SET role=$1, active=$2, name=$3 WHERE id=$4", [role, active, body.name !== undefined ? String(body.name).slice(0, 100) : u.name, id]);
  if (!active) await q("DELETE FROM sessions WHERE user_id=$1", [id]);
  if (body.unlock) await q("UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=$1", [id]);
  audit(c, "user_changed", `user:${id}`, { role, active, unlock: !!body.unlock });
  return c.json({ ok: true });
});

// New link to set a password (forgotten password, lost MFA device: resets MFA too when asked)
admin.post("/users/:id/reset", async (c) => {
  const id = +c.req.param("id");
  const body = await c.req.json().catch(() => ({}));
  const u = await one("SELECT id FROM users WHERE id=$1", [id]);
  if (!u) return c.json({ error: "Nicht gefunden" }, 404);
  if (body.reset_2fa) {
    await q("UPDATE users SET totp_enabled=FALSE, totp_secret=NULL WHERE id=$1", [id]);
    await q("DELETE FROM backup_codes WHERE user_id=$1", [id]);
  }
  await q("UPDATE users SET password_hash=NULL WHERE id=$1", [id]);
  await q("DELETE FROM sessions WHERE user_id=$1", [id]);
  await q("DELETE FROM api_tokens WHERE user_id=$1", [id]);
  const token = await newInvite(id);
  audit(c, "user_reset", `user:${id}`, { reset_2fa: !!body.reset_2fa });
  return c.json({ link: inviteLink(c, token) });
});

// Deleting a person removes their account, sessions, tokens and backup codes. Their entries stay (author set to empty).
admin.delete("/users/:id", async (c) => {
  const id = +c.req.param("id");
  if (id === c.get("user").id) return c.json({ error: "Du kannst dein eigenes Konto hier nicht löschen." }, 400);
  const u = await one("SELECT role, email FROM users WHERE id=$1", [id]);
  if (!u) return c.json({ error: "Nicht gefunden" }, 404);
  if (u.role === "admin" && !(await adminsLeft(id))) return c.json({ error: "Es muss mindestens ein aktiver Admin bleiben." }, 400);
  await q("DELETE FROM users WHERE id=$1", [id]);
  // The audit log keeps the action but no longer the person's e-mail address
  await q("UPDATE audit_log SET user_email=NULL WHERE user_id IS NULL AND user_email=$1", [u.email]);
  audit(c, "user_deleted", `user:${id}`);
  return c.json({ ok: true });
});

admin.get("/audit", async (c) => {
  const before = +c.req.query("before") || null;
  const rows = await all(`SELECT id, at, user_email, action, target, detail, ip FROM audit_log ${before ? "WHERE id < $1" : ""} ORDER BY id DESC LIMIT 200`, before ? [before] : []);
  return c.json(rows);
});

// Optional: asks GitHub for the newest release. Sends no data about this instance.
let updateCache = { at: 0, latest: null };
admin.get("/update", async (c) => {
  if (!settings().update_check) return c.json({ current: VERSION, latest: null, disabled: true });
  if (Date.now() - updateCache.at > 12 * 3600_000) {
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: "application/vnd.github+json", "user-agent": "knowyourdoc" }, signal: AbortSignal.timeout(5000) });
      updateCache = { at: Date.now(), latest: r.ok ? (await r.json()).tag_name?.replace(/^v/, "") || null : null };
    } catch { updateCache = { at: Date.now(), latest: null }; }
  }
  const newer = updateCache.latest && updateCache.latest.localeCompare(VERSION, undefined, { numeric: true }) > 0;
  return c.json({ current: VERSION, latest: updateCache.latest, update_available: !!newer, url: `https://github.com/${REPO}/releases` });
});
