// Command line helpers for emergencies, run on the server:
//   npm run reset-admin -- admin@example.com     new password link + MFA reset for that admin
//   docker compose exec app npm run reset-admin -- admin@example.com
import { connect, migrate, one, q } from "./src/db.js";
import { randomToken, sha256 } from "./src/security.js";
import { loadSettings, settings } from "./src/settings.js";

const [cmd, email] = process.argv.slice(2);
if (cmd !== "reset-admin" || !email) {
  console.log("Verwendung: npm run reset-admin -- <E-Mail eines Admins>");
  process.exit(1);
}
const pool = await connect();
if (!pool) { console.error("Keine Datenbank konfiguriert."); process.exit(1); }
await migrate();
await loadSettings();
const u = await one("SELECT id FROM users WHERE email=$1 AND role='admin'", [email.toLowerCase()]);
if (!u) { console.error("Kein Admin mit dieser E-Mail gefunden."); process.exit(1); }
const token = randomToken(24);
await q(`UPDATE users SET password_hash=NULL, totp_enabled=FALSE, totp_secret=NULL, failed_logins=0, locked_until=NULL, active=TRUE,
  invite_hash=$1, invite_expires=now() + interval '1 day' WHERE id=$2`, [sha256(token), u.id]);
await q("DELETE FROM backup_codes WHERE user_id=$1", [u.id]);
await q("DELETE FROM sessions WHERE user_id=$1", [u.id]);
await q("INSERT INTO audit_log (user_id, user_email, action, target) VALUES ($1,$2,'admin_reset_cli',$3)", [u.id, email, `user:${u.id}`]);
const base = settings().base_url || "http://localhost:3000";
console.log(`\nPasswort und MFA wurden zurückgesetzt. Neues Passwort setzen (24 h gültig):\n\n  ${base}/login#invite=${token}\n`);
await pool.end();
