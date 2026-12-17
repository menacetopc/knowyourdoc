// Web installer (database connection) and first-run setup wizard (admin + company).
// Both steps need the one-time setup code from the server log / data/setup-code.txt, so nobody can take over
// a freshly started instance that happens to be reachable from the internet.
import { Hono } from "hono";
import { testConnection } from "../db.js";
import { tx } from "../db.js";
import { writeFileConfig, databaseFromEnv } from "../config.js";
import { hashPassword, passwordProblem, safeEqual, rateLimit } from "../security.js";
import { createSession, clientIp } from "../auth.js";
import { setSetting, cleanSettings } from "../settings.js";
import { state, initialise, clearSetupCode } from "../state.js";
import { loadDemo, loadEmpty } from "../demo.js";
import { audit } from "../audit.js";

export const setup = new Hono();

function checkCode(c, code) {
  if (!rateLimit("setup:" + clientIp(c), 15, 15 * 60_000)) return "Zu viele Versuche. Bitte warte 15 Minuten.";
  const want = (state.setupCode || "").replace(/-/g, "");
  const got = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!want || !safeEqual(want, got)) return "Der Setup-Code stimmt nicht. Du findest ihn im Server-Log oder in der Datei data/setup-code.txt.";
  return null;
}

setup.get("/state", (c) => c.json({ phase: state.phase, dbFromEnv: databaseFromEnv(), dbError: state.phase === "waiting" ? state.dbError : null }));

// Step 0 (only without Docker/env config): test and save the PostgreSQL connection
setup.post("/database", async (c) => {
  if (state.phase !== "install") return c.json({ error: "Die Datenbank ist bereits eingerichtet." }, 404);
  const b = await c.req.json().catch(() => ({}));
  const err = checkCode(c, b.code);
  if (err) return c.json({ error: err }, 403);
  const cfg = {
    host: String(b.host || "localhost").trim(), port: +(b.port || 5432), database: String(b.database || "").trim(),
    user: String(b.user || "").trim(), password: String(b.password || ""),
    ...(b.ssl ? { ssl: { rejectUnauthorized: b.ssl !== "insecure" } } : {}),
  };
  if (!cfg.database || !cfg.user) return c.json({ error: "Datenbankname und Benutzer sind Pflicht." }, 400);
  try {
    await testConnection(cfg);
  } catch (e) {
    return c.json({ error: "Verbindung fehlgeschlagen: " + e.message }, 400);
  }
  writeFileConfig({ database: cfg });
  // initialise() keeps the current setup code, so the same code works for the next step
  await initialise();
  return c.json({ ok: true, phase: state.phase });
});

// Step 1: company, URL, admin account, demo content
setup.post("/complete", async (c) => {
  if (state.phase !== "setup") return c.json({ error: "Die Einrichtung ist bereits abgeschlossen." }, 404);
  const b = await c.req.json().catch(() => ({}));
  const err = checkCode(c, b.code);
  if (err) return c.json({ error: err }, 403);
  const email = String(b.email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.json({ error: "Bitte eine gültige E-Mail-Adresse eingeben." }, 400);
  const problem = passwordProblem(b.password);
  if (problem) return c.json({ error: problem }, 400);
  let clean;
  try { clean = cleanSettings({ company_name: b.company_name, base_url: b.base_url, language: b.language }); }
  catch (e) { return c.json({ error: e.message }, 400); }
  const hash = await hashPassword(b.password);

  const userId = await tx(async (cl) => {
    // Lock against a second, simultaneous setup request
    const done = await cl.query("SELECT value FROM settings WHERE key='setup_completed' FOR UPDATE");
    if (done.rows[0]?.value === true) throw new Error("Die Einrichtung ist bereits abgeschlossen.");
    const u = await cl.query("INSERT INTO users (email, name, role, password_hash) VALUES ($1,$2,'admin',$3) RETURNING id",
      [email, String(b.name || "").trim().slice(0, 100), hash]);
    for (const [k, v] of Object.entries(clean)) await setSetting(k, v, cl);
    if (b.demo) await loadDemo(cl, u.rows[0].id); else await loadEmpty(cl);
    await setSetting("setup_completed", true, cl);
    return u.rows[0].id;
  }).catch((e) => ({ error: e.message }));
  if (userId?.error) return c.json({ error: userId.error }, 409);

  state.phase = "ready";
  clearSetupCode();
  await createSession(c, userId);
  audit(c, "setup_completed", `user:${userId}`, { demo: !!b.demo }, { id: userId, email });
  return c.json({ ok: true });
});
