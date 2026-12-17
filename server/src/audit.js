// Audit log: who did what and when. Never stores entry contents, only ids and titles.
import { q } from "./db.js";
import { clientIp } from "./auth.js";

export function audit(c, action, target = null, detail = null, userOverride = null) {
  const u = userOverride || c?.get?.("user") || null;
  return q("INSERT INTO audit_log (user_id, user_email, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5,$6)",
    [u?.id || null, u?.email || null, action, target, detail ? JSON.stringify(detail) : null, c ? clientIp(c) : null])
    .catch((e) => console.error("[audit]", e.message));
}
