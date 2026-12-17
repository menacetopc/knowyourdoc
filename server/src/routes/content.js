// Knowledge base API used by the web interface.
import { Hono } from "hono";
import { one, all, q, tx } from "../db.js";
import { requireUser } from "../auth.js";
import { settings, setSetting } from "../settings.js";
import { audit } from "../audit.js";
import {
  saveEntry, search, listEntries, isInSubtree, getEntry, deleteEntry, insertTopic, stats, importData, exportData, rowToEntry,
} from "../content.js";

export const content = new Hono();
const read = requireUser("reader"), write = requireUser("editor"), adminOnly = requireUser("admin");
const body = (c) => c.req.json().catch(() => ({}));
const bad = (c, msg, status = 400) => c.json({ error: msg }, status);

content.get("/tree", read, async (c) => {
  const topics = await all("SELECT * FROM topics ORDER BY sort, name");
  const counts = await all("SELECT topic_id, COUNT(*)::int AS n, MAX(updated_at) AS last FROM entries GROUP BY topic_id");
  const cm = Object.fromEntries(counts.map((x) => [x.topic_id, x]));
  return c.json(topics.map((t) => ({ ...t, count: cm[t.id]?.n || 0, last: cm[t.id]?.last || null })));
});

content.post("/topics", write, async (c) => {
  const b = await body(c);
  if (!String(b.name || "").trim()) return bad(c, "Name fehlt");
  if (b.parent_id && !(await one("SELECT id FROM topics WHERE id=$1", [+b.parent_id]))) return bad(c, "Oberthema nicht gefunden");
  const t = await tx((cl) => insertTopic(cl, { parent_id: b.parent_id ? +b.parent_id : null, name: String(b.name).trim(), icon: b.icon || "folder", description: b.description || "" }));
  audit(c, "topic_created", `topic:${t.id}`, { name: t.name });
  return c.json(t, 201);
});

content.put("/topics/:id", write, async (c) => {
  const id = +c.req.param("id"), b = await body(c);
  const t = await one("SELECT * FROM topics WHERE id=$1", [id]);
  if (!t) return bad(c, "Nicht gefunden", 404);
  const parent = b.parent_id === undefined ? t.parent_id : (b.parent_id ? +b.parent_id : null);
  if (parent) {
    if (!(await one("SELECT id FROM topics WHERE id=$1", [parent]))) return bad(c, "Oberthema nicht gefunden");
    // A topic cannot be moved below itself or one of its own subtopics
    if (await isInSubtree(id, parent)) return bad(c, "Ein Thema kann nicht unter sich selbst verschoben werden.");
  }
  await q("UPDATE topics SET name=$1, icon=$2, description=$3, parent_id=$4, sort=$5 WHERE id=$6",
    [String(b.name ?? t.name).slice(0, 120), String(b.icon ?? t.icon).slice(0, 40), String(b.description ?? t.description).slice(0, 500), parent, +(b.sort ?? t.sort), id]);
  audit(c, "topic_changed", `topic:${id}`);
  return c.json({ ok: true });
});

content.delete("/topics/:id", write, async (c) => {
  const id = +c.req.param("id");
  const sub = await one("SELECT COUNT(*)::int AS n FROM topics WHERE parent_id=$1", [id]);
  const ent = await one("SELECT COUNT(*)::int AS n FROM entries WHERE topic_id=$1", [id]);
  if (sub.n || ent.n) return bad(c, "Thema ist nicht leer. Verschiebe oder lösche zuerst Unterthemen und Einträge.", 409);
  const t = await one("DELETE FROM topics WHERE id=$1 RETURNING name", [id]);
  if (t) audit(c, "topic_deleted", `topic:${id}`, { name: t.name });
  return c.json({ ok: true });
});

content.get("/entries", read, async (c) => {
  const p = c.req.query();
  return c.json(await listEntries({ topic: p.topic, deep: p.deep === "1", type: p.type, tag: p.tag, pinned: p.pinned, pii: p.pii, sort: p.sort, limit: p.limit }));
});

content.post("/entries", write, async (c) => {
  try {
    const id = await saveEntry(null, await body(c), c.get("user").id);
    audit(c, "entry_created", `entry:${id}`);
    return c.json({ id }, 201);
  } catch (e) { return bad(c, e.message); }
});

content.get("/entries/:id{[0-9]+}", read, async (c) => {
  const e = await getEntry(+c.req.param("id"));
  return e ? c.json(e) : bad(c, "Nicht gefunden", 404);
});

content.put("/entries/:id{[0-9]+}", write, async (c) => {
  const id = +c.req.param("id");
  try {
    await saveEntry(id, await body(c), c.get("user").id);
    audit(c, "entry_changed", `entry:${id}`);
    return c.json({ id });
  } catch (e) { return bad(c, e.message); }
});

content.delete("/entries/:id{[0-9]+}", write, async (c) => {
  const id = +c.req.param("id");
  const r = await deleteEntry(id);
  if (r) audit(c, "entry_deleted", `entry:${id}`, { title: r.title });
  return c.json({ ok: true });
});

content.post("/entries/:id{[0-9]+}/pin", write, async (c) => {
  await q("UPDATE entries SET pinned = NOT pinned WHERE id=$1", [+c.req.param("id")]);
  return c.json({ ok: true });
});

content.get("/entries/:id{[0-9]+}/versions", read, async (c) => c.json(await all(
  `SELECT v.id, v.title, v.body, v.saved_at, u.name AS saved_by FROM versions v LEFT JOIN users u ON u.id = v.saved_by
   WHERE v.entry_id=$1 ORDER BY v.id DESC LIMIT 50`, [+c.req.param("id")])));

content.get("/search", read, async (c) => c.json(await search(c.req.query("q") || "")));
content.get("/stats", read, async (c) => c.json(await stats()));

// Customer watchlist (only SHA-256 fingerprints) + extra allowed domains for the privacy check
content.get("/settings", read, (c) => c.json({ watchlist: settings().watchlist || [], allowed_domains: settings().allowed_domains || [] }));
content.put("/settings", write, async (c) => {
  const b = await body(c);
  const list = (Array.isArray(b.watchlist) ? b.watchlist : []).filter((h) => /^[0-9a-f]{64}$/.test(h)).slice(0, 5000);
  const uniq = [...new Set(list)];
  await setSetting("watchlist", uniq);
  audit(c, "watchlist_changed", null, { count: uniq.length });
  return c.json({ ok: true, count: uniq.length });
});

content.get("/export", adminOnly, async (c) => {
  const data = await exportData();
  audit(c, "export", null, { entries: data.entries.length });
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="knowyourdoc-export-${new Date().toISOString().slice(0, 10)}.json"` },
  });
});

content.post("/import", adminOnly, async (c) => {
  try {
    const n = await importData(await body(c), c.get("user").id);
    audit(c, "import", null, { entries: n });
    return c.json({ ok: true, imported: n });
  } catch (e) { return bad(c, e.message); }
});

export { rowToEntry };
