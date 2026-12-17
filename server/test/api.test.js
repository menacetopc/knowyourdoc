// End-to-end API test against a real PostgreSQL database.
// Run: TEST_DATABASE_URL=postgres://user:pw@localhost/knowyourdoc_test npm test
// The database is wiped at the start, so never point this at real data.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DB = process.env.TEST_DATABASE_URL;
const skip = !DB && "TEST_DATABASE_URL not set";

let base, server, pool, state;
const jar = new Map(); // one cookie jar per "browser"

async function call(who, method, url, body, extra = {}) {
  const headers = { "x-kyd": "1", ...extra };
  if (jar.get(who)) headers.cookie = jar.get(who);
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers["content-type"] = "application/json"; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers, body: payload, redirect: "manual" });
  const sc = res.headers.getSetCookie?.() || [];
  for (const c of sc) if (c.startsWith("kyd_session=")) jar.set(who, c.split(";")[0]);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  if (skip) return;
  process.env.DATABASE_URL = DB;
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kyd-test-"));
  const pg = (await import("pg")).default;
  const c = new pg.Client({ connectionString: DB });
  await c.connect();
  await c.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await c.end();
  const { initialise, state: st } = await import("../src/state.js");
  const { createApp } = await import("../src/app.js");
  const { serve } = await import("@hono/node-server");
  const db = await import("../src/db.js");
  await initialise();
  state = st;
  pool = db.getPool();
  await new Promise((r) => { server = serve({ fetch: createApp().fetch, port: 0 }, (info) => { base = `http://127.0.0.1:${info.port}`; r(); }); });
});
after(async () => { server?.close(); await pool?.end(); });

const ADMIN = { email: "admin@example.com", password: "correct horse battery staple" };

test("setup wizard needs the setup code", { skip }, async () => {
  assert.equal(state.phase, "setup");
  const r = await call("a", "POST", "/api/setup/complete", { code: "WRONG", ...ADMIN, company_name: "Test IT", base_url: "https://kb.example.com", demo: true });
  assert.equal(r.status, 403);
});

test("setup completes with demo content and locks itself", { skip }, async () => {
  const r = await call("a", "POST", "/api/setup/complete", { code: state.setupCode, ...ADMIN, name: "Ada", company_name: "Test IT", base_url: "https://kb.example.com", demo: true });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(state.phase, "ready");
  const again = await call("x", "POST", "/api/setup/complete", { code: "x", ...ADMIN });
  assert.equal(again.status, 404);
  assert.equal((await call("x", "GET", "/setup")).status, 404);
});

test("demo content is free of privacy findings", { skip }, async () => {
  const s = await call("a", "GET", "/api/stats");
  assert.ok(s.data.total >= 5);
  assert.equal(s.data.pii, 0);
});

test("API refuses anonymous calls and cross-site writes", { skip }, async () => {
  assert.equal((await call("anon", "GET", "/api/tree")).status, 401);
  const noHeader = await fetch(base + "/api/topics", { method: "POST", headers: { cookie: jar.get("a"), "content-type": "application/json" }, body: "{}" });
  assert.equal(noHeader.status, 403);
  const foreign = await call("a", "POST", "/api/topics", { name: "x" }, { origin: "https://evil.example" });
  assert.equal(foreign.status, 403);
});

test("security headers are set", { skip }, async () => {
  const r = await call("a", "GET", "/");
  assert.match(r.headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal(r.headers.get("x-frame-options"), "DENY");
});

test("topics nest without limit and cannot loop", { skip }, async () => {
  let parent = null; const ids = [];
  for (let i = 0; i < 6; i++) {
    const r = await call("a", "POST", "/api/topics", { name: "Ebene " + i, parent_id: parent });
    assert.equal(r.status, 201);
    parent = r.data.id; ids.push(parent);
  }
  const e = await call("a", "POST", "/api/entries", { title: "Tief unten", type: "Notiz", topic_id: ids[5], body: "x" });
  assert.equal(e.status, 201);
  const deep = await call("a", "GET", `/api/entries?topic=${ids[0]}&deep=1`);
  assert.ok(deep.data.some((x) => x.title === "Tief unten"));
  const loop = await call("a", "PUT", `/api/topics/${ids[0]}`, { parent_id: ids[4] });
  assert.equal(loop.status, 400);
});

test("search finds entries by prefix", { skip }, async () => {
  const r = await call("a", "GET", "/api/search?q=druckauftr");
  assert.ok(r.data.length >= 1);
  assert.match(r.data[0].title, /Druckaufträge/);
});

test("privacy check flags customer data on save", { skip }, async () => {
  const tree = (await call("a", "GET", "/api/tree")).data;
  const r = await call("a", "POST", "/api/entries", { title: "Test", type: "Notiz", topic_id: tree[0].id, body: "Passwort: Geheim123 und max.meier@kunde-ag.ch" });
  const e = await call("a", "GET", "/api/entries/" + r.data.id);
  assert.ok(e.data.pii >= 2);
});

test("image upload accepts PNG and refuses SVG", { skip }, async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c00000000049454e44ae426082", "hex");
  const fd = new FormData(); fd.append("file", new Blob([png], { type: "image/png" }), "a.png");
  const r = await call("a", "POST", "/api/uploads", fd);
  assert.equal(r.status, 201);
  const img = await call("a", "GET", r.data.url);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get("content-type"), "image/png");
  assert.equal((await call("anon", "GET", r.data.url)).status, 401);
  const svg = new FormData(); svg.append("file", new Blob(["<svg onload=alert(1)></svg>"], { type: "image/svg+xml" }), "x.svg");
  assert.equal((await call("a", "POST", "/api/uploads", svg)).status, 415);
});

test("MFA with authenticator code and one-time backup codes", { skip }, async () => {
  const { totpNow } = await import("../src/security.js");
  const s = await call("a", "POST", "/api/me/2fa/setup", { password: ADMIN.password });
  assert.equal(s.status, 200);
  const en = await call("a", "POST", "/api/me/2fa/enable", { code: totpNow(s.data.secret) });
  assert.equal(en.status, 200);
  assert.equal(en.data.backup_codes.length, 10);

  // fresh browser: password alone is not enough
  const l = await call("b", "POST", "/api/auth/login", ADMIN);
  assert.equal(l.data.need2fa, true);
  assert.equal((await call("b", "GET", "/api/tree")).status, 401);
  assert.equal((await call("b", "POST", "/api/auth/2fa", { code: "000000" })).status, 401);
  const ok = await call("b", "POST", "/api/auth/2fa", { code: en.data.backup_codes[0] });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.backup_codes_left, 9);
  assert.equal((await call("b", "GET", "/api/tree")).status, 200);

  // the same backup code does not work twice
  await call("c", "POST", "/api/auth/login", ADMIN);
  assert.equal((await call("c", "POST", "/api/auth/2fa", { code: en.data.backup_codes[0] })).status, 401);
  assert.equal((await call("c", "POST", "/api/auth/2fa", { code: totpNow(s.data.secret) })).status, 200);
});

test("account locks after repeated wrong passwords", { skip }, async () => {
  const inv = await call("a", "POST", "/api/admin/users", { email: "lock@example.com", role: "reader" });
  const token = inv.data.link.split("invite=")[1];
  assert.equal((await call("l", "POST", "/api/auth/invite", { token, password: "a good long passphrase" })).status, 200);
  for (let i = 0; i < 5; i++) await call("l2", "POST", "/api/auth/login", { email: "lock@example.com", password: "wrong password!!" });
  const r = await call("l2", "POST", "/api/auth/login", { email: "lock@example.com", password: "a good long passphrase" });
  assert.equal(r.status, 423);
});

test("readers cannot write", { skip }, async () => {
  const inv = await call("a", "POST", "/api/admin/users", { email: "reader@example.com", role: "reader" });
  const token = inv.data.link.split("invite=")[1];
  await call("r", "POST", "/api/auth/invite", { token, password: "another long passphrase" });
  assert.equal((await call("r", "GET", "/api/tree")).status, 200);
  assert.equal((await call("r", "POST", "/api/topics", { name: "nope" })).status, 403);
  assert.equal((await call("r", "GET", "/api/admin/users")).status, 403);
});

test("MCP needs a token and respects read-only tokens", { skip }, async () => {
  const rpc = (token, method, params = {}) => fetch(base + "/mcp", {
    method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }).then(async (r) => ({ status: r.status, data: await r.json() }));
  assert.equal((await rpc(null, "tools/list")).status, 401);
  const ro = await call("a", "POST", "/api/me/tokens", { name: "read", can_write: false });
  const rw = await call("a", "POST", "/api/me/tokens", { name: "write", can_write: true });
  const list = await rpc(ro.data.token, "tools/list");
  assert.ok(!list.data.result.tools.some((t) => t.name === "kb_create_entry"));
  const hit = await rpc(ro.data.token, "tools/call", { name: "kb_search", arguments: { query: "spooler" } });
  assert.match(hit.data.result.content[0].text, /Druckaufträge/);
  const tree = (await call("a", "GET", "/api/tree")).data;
  const blocked = await rpc(rw.data.token, "tools/call", { name: "kb_create_entry", arguments: { title: "x", topic_id: tree[0].id, type: "Notiz", body: "Mail an hans.muster@firma-xy.ch" } });
  assert.equal(blocked.data.result.isError, true);
  const saved = await rpc(rw.data.token, "tools/call", { name: "kb_create_entry", arguments: { title: "Von Claude", topic_id: tree[0].id, type: "Notiz", body: "Anonymer Inhalt" } });
  assert.match(saved.data.result.content[0].text, /Gespeichert/);
});

test("mandatory MFA blocks users until they enrol", { skip }, async () => {
  await call("a", "PUT", "/api/admin/settings", { require_2fa: true });
  const r = await call("r", "GET", "/api/tree");
  assert.equal(r.status, 403);
  assert.equal(r.data.code, "2fa_required");
  assert.equal((await call("r", "GET", "/api/me")).data.must_enroll_2fa, true);
  await call("a", "PUT", "/api/admin/settings", { require_2fa: false });
});

test("audit log records security events", { skip }, async () => {
  const r = await call("a", "GET", "/api/admin/audit");
  const actions = new Set(r.data.map((x) => x.action));
  for (const a of ["setup_completed", "2fa_enabled", "login_backup_code", "account_locked", "token_created"]) assert.ok(actions.has(a), a);
});

test("export contains entries and images, import restores them", { skip }, async () => {
  const ex = await call("a", "GET", "/api/export");
  assert.ok(ex.data.entries.length > 5);
  assert.ok(ex.data.uploads.length >= 1);
  const im = await call("a", "POST", "/api/import", ex.data);
  assert.equal(im.status, 200);
  assert.equal(im.data.imported, ex.data.entries.length);
});
