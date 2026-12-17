// Login, MFA, invitations and the signed-in user's own account.
import { Hono } from "hono";
import { one, all, q, tx } from "../db.js";
import {
  hashPassword, verifyPassword, passwordProblem, verifyTotp, newTotpSecret, randomToken, sha256, rateLimit,
  backupCodes, normalizeBackupCode,
} from "../security.js";
import { createSession, destroySession, clientIp, requireUser } from "../auth.js";
import { settings } from "../settings.js";
import { audit } from "../audit.js";
import { VERSION } from "../config.js";

const LOCK_AFTER = 5, LOCK_MINUTES = 15;
export const account = new Hono();

const tooMany = (c) => c.json({ error: "Zu viele Versuche. Bitte warte ein paar Minuten." }, 429);

async function registerFailure(c, user, action) {
  if (user) {
    const r = await one(`UPDATE users SET failed_logins = failed_logins + 1,
      locked_until = CASE WHEN failed_logins + 1 >= $2 THEN now() + ($3 || ' minutes')::interval ELSE locked_until END
      WHERE id=$1 RETURNING failed_logins, locked_until`, [user.id, LOCK_AFTER, String(LOCK_MINUTES)]);
    if (r.failed_logins === LOCK_AFTER) audit(c, "account_locked", `user:${user.id}`, null, user);
  }
  audit(c, action, user ? `user:${user.id}` : null, null, user);
}

const isLocked = (u) => u.locked_until && new Date(u.locked_until) > new Date();

account.post("/auth/login", async (c) => {
  const ip = clientIp(c);
  const body = await c.req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase().slice(0, 200);
  if (!rateLimit("login-ip:" + ip, 20, 10 * 60_000) || !rateLimit("login-mail:" + email, 10, 10 * 60_000)) return tooMany(c);
  const user = await one("SELECT * FROM users WHERE email=$1", [email]);
  const ok = await verifyPassword(String(body.password || ""), user?.password_hash);
  if (!user || !user.active || !ok || isLocked(user)) {
    if (user && isLocked(user)) return c.json({ error: `Konto vorübergehend gesperrt. Versuche es in ${LOCK_MINUTES} Minuten wieder.` }, 423);
    await registerFailure(c, user && user.active ? user : null, "login_failed");
    return c.json({ error: "E-Mail oder Passwort ist falsch." }, 401);
  }
  if (user.totp_enabled) {
    await createSession(c, user.id, { pending2fa: true });
    return c.json({ need2fa: true });
  }
  await q("UPDATE users SET failed_logins=0, locked_until=NULL, last_login=now() WHERE id=$1", [user.id]);
  await createSession(c, user.id);
  audit(c, "login", `user:${user.id}`, null, user);
  return c.json({ ok: true });
});

// Second step: TOTP code or one of the 10 backup codes
account.post("/auth/2fa", async (c) => {
  const u = c.get("user");
  if (!u || !u.pending_2fa) return c.json({ error: "Bitte zuerst mit Passwort anmelden." }, 401);
  if (!rateLimit("2fa:" + u.id, 10, 10 * 60_000)) return tooMany(c);
  const body = await c.req.json().catch(() => ({}));
  const full = await one("SELECT * FROM users WHERE id=$1", [u.id]);
  if (isLocked(full)) return c.json({ error: "Konto vorübergehend gesperrt." }, 423);
  let ok = verifyTotp(full.totp_secret, body.code), usedBackup = false;
  if (!ok) {
    const code = normalizeBackupCode(body.code);
    if (code.length === 8) {
      const r = await one("UPDATE backup_codes SET used_at=now() WHERE user_id=$1 AND code_hash=$2 AND used_at IS NULL RETURNING id", [u.id, sha256(code)]);
      ok = usedBackup = !!r;
    }
  }
  if (!ok) {
    await registerFailure(c, full, "2fa_failed");
    return c.json({ error: "Der Code stimmt nicht." }, 401);
  }
  await destroySession(c);
  await q("UPDATE users SET failed_logins=0, locked_until=NULL, last_login=now() WHERE id=$1", [u.id]);
  await createSession(c, u.id);
  audit(c, usedBackup ? "login_backup_code" : "login", `user:${u.id}`, null, full);
  const left = usedBackup ? (await one("SELECT COUNT(*)::int AS n FROM backup_codes WHERE user_id=$1 AND used_at IS NULL", [u.id])).n : null;
  return c.json({ ok: true, backup_codes_left: left });
});

account.post("/auth/logout", async (c) => {
  const u = c.get("user");
  await destroySession(c);
  if (u) audit(c, "logout", `user:${u.id}`);
  return c.json({ ok: true });
});

// Accept an invitation or a password reset link: set name + password
account.post("/auth/invite", async (c) => {
  if (!rateLimit("invite:" + clientIp(c), 20, 10 * 60_000)) return tooMany(c);
  const body = await c.req.json().catch(() => ({}));
  const token = String(body.token || "");
  const user = token ? await one("SELECT * FROM users WHERE invite_hash=$1 AND invite_expires > now() AND active", [sha256(token)]) : null;
  if (!user) return c.json({ error: "Der Link ist ungültig oder abgelaufen. Bitte frag einen Admin nach einem neuen." }, 400);
  if (body.check) return c.json({ email: user.email, name: user.name });
  const problem = passwordProblem(body.password);
  if (problem) return c.json({ error: problem }, 400);
  await q("UPDATE users SET password_hash=$1, name=COALESCE(NULLIF($2,''), name), invite_hash=NULL, invite_expires=NULL, failed_logins=0, locked_until=NULL WHERE id=$3",
    [await hashPassword(body.password), String(body.name || "").trim().slice(0, 100), user.id]);
  await q("DELETE FROM sessions WHERE user_id=$1", [user.id]);
  await createSession(c, user.id);
  audit(c, "password_set_via_link", `user:${user.id}`, null, user);
  return c.json({ ok: true });
});

// ---------- Signed-in user ----------
const me = new Hono();
me.use("*", requireUser("reader", { enrolling: true }));

me.get("/", async (c) => {
  const u = c.get("user");
  const left = (await one("SELECT COUNT(*)::int AS n FROM backup_codes WHERE user_id=$1 AND used_at IS NULL", [u.id])).n;
  const s = settings();
  return c.json({
    id: u.id, email: u.email, name: u.name, role: u.role, totp_enabled: u.totp_enabled, backup_codes_left: left,
    must_enroll_2fa: s.require_2fa && !u.totp_enabled, via_token: !!u.token_id,
    company: s.company_name, base_url: s.base_url, version: VERSION,
  });
});

me.put("/", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  await q("UPDATE users SET name=$1 WHERE id=$2", [String(body.name || "").trim().slice(0, 100), c.get("user").id]);
  return c.json({ ok: true });
});

async function checkPassword(c, password) {
  const row = await one("SELECT password_hash FROM users WHERE id=$1", [c.get("user").id]);
  return verifyPassword(String(password || ""), row.password_hash);
}

me.put("/password", async (c) => {
  const u = c.get("user");
  if (!rateLimit("pw:" + u.id, 10, 10 * 60_000)) return tooMany(c);
  const body = await c.req.json().catch(() => ({}));
  if (!(await checkPassword(c, body.current))) return c.json({ error: "Das aktuelle Passwort stimmt nicht." }, 400);
  const problem = passwordProblem(body.password);
  if (problem) return c.json({ error: problem }, 400);
  await q("UPDATE users SET password_hash=$1 WHERE id=$2", [await hashPassword(body.password), u.id]);
  await q("DELETE FROM sessions WHERE user_id=$1 AND id<>$2", [u.id, u.sid]);
  audit(c, "password_changed", `user:${u.id}`);
  return c.json({ ok: true });
});

async function newBackupCodes(client, userId) {
  const codes = backupCodes(10);
  await client.query("DELETE FROM backup_codes WHERE user_id=$1", [userId]);
  for (const code of codes) await client.query("INSERT INTO backup_codes (user_id, code_hash) VALUES ($1,$2)", [userId, sha256(normalizeBackupCode(code))]);
  return codes;
}

me.post("/2fa/setup", async (c) => {
  const u = c.get("user");
  const body = await c.req.json().catch(() => ({}));
  if (!(await checkPassword(c, body.password))) return c.json({ error: "Das Passwort stimmt nicht." }, 400);
  if (u.totp_enabled) return c.json({ error: "MFA ist bereits aktiv." }, 400);
  const secret = newTotpSecret();
  await q("UPDATE users SET totp_secret=$1 WHERE id=$2", [secret, u.id]);
  const issuer = encodeURIComponent(settings().company_name || "KnowYourDoc");
  const uri = `otpauth://totp/${issuer}:${encodeURIComponent(u.email)}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  return c.json({ secret, uri });
});

me.post("/2fa/enable", async (c) => {
  const u = c.get("user");
  const body = await c.req.json().catch(() => ({}));
  const row = await one("SELECT totp_secret FROM users WHERE id=$1", [u.id]);
  if (!row.totp_secret || !verifyTotp(row.totp_secret, body.code)) return c.json({ error: "Der Code stimmt nicht. Prüfe die Uhrzeit auf dem Handy." }, 400);
  const codes = await tx(async (cl) => {
    await cl.query("UPDATE users SET totp_enabled=TRUE WHERE id=$1", [u.id]);
    return newBackupCodes(cl, u.id);
  });
  audit(c, "2fa_enabled", `user:${u.id}`);
  return c.json({ ok: true, backup_codes: codes });
});

me.post("/2fa/disable", async (c) => {
  const u = c.get("user");
  if (settings().require_2fa) return c.json({ error: "MFA ist für alle Konten vorgeschrieben und kann nicht ausgeschaltet werden." }, 400);
  const body = await c.req.json().catch(() => ({}));
  if (!(await checkPassword(c, body.password))) return c.json({ error: "Das Passwort stimmt nicht." }, 400);
  await q("UPDATE users SET totp_enabled=FALSE, totp_secret=NULL WHERE id=$1", [u.id]);
  await q("DELETE FROM backup_codes WHERE user_id=$1", [u.id]);
  audit(c, "2fa_disabled", `user:${u.id}`);
  return c.json({ ok: true });
});

me.post("/backup-codes", async (c) => {
  const u = c.get("user");
  const body = await c.req.json().catch(() => ({}));
  if (!u.totp_enabled) return c.json({ error: "Zuerst MFA einrichten." }, 400);
  if (!(await checkPassword(c, body.password))) return c.json({ error: "Das Passwort stimmt nicht." }, 400);
  const codes = await tx((cl) => newBackupCodes(cl, u.id));
  audit(c, "backup_codes_regenerated", `user:${u.id}`);
  return c.json({ backup_codes: codes });
});

me.get("/sessions", async (c) => {
  const u = c.get("user");
  const rows = await all("SELECT id, ip, user_agent, created_at, expires_at FROM sessions WHERE user_id=$1 AND expires_at > now() AND NOT pending_2fa ORDER BY created_at DESC", [u.id]);
  return c.json(rows.map((r) => ({ current: r.id === u.sid, ip: r.ip, user_agent: r.user_agent, created_at: r.created_at, expires_at: r.expires_at })));
});
me.delete("/sessions", async (c) => {
  const u = c.get("user");
  await q("DELETE FROM sessions WHERE user_id=$1 AND id<>$2", [u.id, u.sid]);
  audit(c, "sessions_revoked", `user:${u.id}`);
  return c.json({ ok: true });
});

// Data subject access: everything stored about the signed-in person
me.get("/export", async (c) => {
  const u = c.get("user");
  const profile = await one("SELECT id, email, name, role, totp_enabled, last_login, created_at FROM users WHERE id=$1", [u.id]);
  const sessions = await all("SELECT ip, user_agent, created_at, expires_at FROM sessions WHERE user_id=$1", [u.id]);
  const tokens = await all("SELECT name, prefix, can_write, last_used, created_at FROM api_tokens WHERE user_id=$1", [u.id]);
  const activity = await all("SELECT at, action, target, ip FROM audit_log WHERE user_id=$1 ORDER BY at DESC LIMIT 5000", [u.id]);
  const authored = await all("SELECT id, title, created_at FROM entries WHERE created_by=$1 ORDER BY id", [u.id]);
  audit(c, "personal_data_exported", `user:${u.id}`);
  return new Response(JSON.stringify({ exported_at: new Date().toISOString(), profile, sessions, tokens, activity, authored_entries: authored }, null, 2), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="meine-daten-${new Date().toISOString().slice(0, 10)}.json"` },
  });
});

// Personal API tokens (MCP / Claude)
me.get("/tokens", async (c) => c.json(await all("SELECT id, name, prefix, can_write, last_used, created_at FROM api_tokens WHERE user_id=$1 ORDER BY created_at DESC", [c.get("user").id])));
me.post("/tokens", async (c) => {
  const u = c.get("user");
  const body = await c.req.json().catch(() => ({}));
  const name = String(body.name || "").trim().slice(0, 60) || "Claude";
  const n = await one("SELECT COUNT(*)::int AS n FROM api_tokens WHERE user_id=$1", [u.id]);
  if (n.n >= 20) return c.json({ error: "Maximal 20 Tokens pro Benutzer." }, 400);
  const canWrite = !!body.can_write && u.role !== "reader";
  const token = "kyd_" + randomToken(32);
  const r = await one("INSERT INTO api_tokens (user_id, name, token_hash, prefix, can_write) VALUES ($1,$2,$3,$4,$5) RETURNING id",
    [u.id, name, sha256(token), token.slice(0, 10), canWrite]);
  audit(c, "token_created", `token:${r.id}`, { name, can_write: canWrite });
  return c.json({ id: r.id, token, can_write: canWrite }, 201);
});
me.delete("/tokens/:id", async (c) => {
  const u = c.get("user");
  const r = await one("DELETE FROM api_tokens WHERE id=$1 AND user_id=$2 RETURNING id", [+c.req.param("id"), u.id]);
  if (r) audit(c, "token_revoked", `token:${r.id}`);
  return c.json({ ok: !!r });
});

account.route("/me", me);
