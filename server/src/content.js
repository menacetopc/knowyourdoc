// Topics, entries, versions and search. Shared by the web API and the MCP server.
import { one, all, q, tx } from "./db.js";
import { scanText } from "../../public/pii.js";

export const TYPES = ["Learning", "Anleitung", "Policy", "Baseline", "Checkliste", "Projekt", "Notiz"];

export function rowToEntry(r) {
  if (!r) return null;
  const { search, ...rest } = r;
  return { ...rest, pinned: !!r.pinned };
}

function cleanEntry(data) {
  const title = String(data.title || "").trim().slice(0, 300);
  if (!title) throw new Error("Titel fehlt");
  const type = TYPES.includes(data.type) ? data.type : "Notiz";
  const body = String(data.body || "").slice(0, 2_000_000);
  const tags = (Array.isArray(data.tags) ? data.tags : []).map((t) => String(t).trim().toLowerCase().slice(0, 60)).filter(Boolean).slice(0, 30);
  const meta = {};
  if (data.meta && typeof data.meta === "object" && !Array.isArray(data.meta)) {
    for (const [k, v] of Object.entries(data.meta).slice(0, 20)) meta[String(k).slice(0, 40)] = String(v ?? "").slice(0, 500);
  }
  const topicId = Number(data.topic_id);
  if (!Number.isInteger(topicId) || topicId <= 0) throw new Error("Thema fehlt");
  const pii = scanText(title + "\n" + body + "\n" + Object.values(meta).join("\n")).filter((f) => f.severity === "hoch").length;
  return { title, type, body, tags, meta, topicId, pii, pinned: !!data.pinned };
}

export async function saveEntry(id, data, userId = null, { noVersion = false, client = null } = {}) {
  const e = cleanEntry(data);
  const run = async (cl) => {
    const t = await cl.query("SELECT id FROM topics WHERE id=$1", [e.topicId]);
    if (!t.rows[0]) throw new Error("Thema nicht gefunden");
    if (id) {
      const old = (await cl.query("SELECT * FROM entries WHERE id=$1 FOR UPDATE", [id])).rows[0];
      if (!old) throw new Error("Eintrag nicht gefunden");
      if (!noVersion && (old.body !== e.body || old.title !== e.title))
        await cl.query("INSERT INTO versions (entry_id, title, body, tags, meta, saved_by, saved_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
          [id, old.title, old.body, JSON.stringify(old.tags), JSON.stringify(old.meta), old.updated_by, old.updated_at]);
      await cl.query(`UPDATE entries SET topic_id=$1, title=$2, type=$3, body=$4, tags=$5, meta=$6, pinned=$7, pii=$8, updated_by=$9, updated_at=now() WHERE id=$10`,
        [e.topicId, e.title, e.type, e.body, JSON.stringify(e.tags), JSON.stringify(e.meta), e.pinned, e.pii, userId, id]);
      return id;
    }
    const r = await cl.query(`INSERT INTO entries (topic_id, title, type, body, tags, meta, pinned, pii, created_by, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9) RETURNING id`,
      [e.topicId, e.title, e.type, e.body, JSON.stringify(e.tags), JSON.stringify(e.meta), e.pinned, e.pii, userId]);
    return r.rows[0].id;
  };
  return client ? run(client) : tx(run);
}

/**
 * SQL for the ids of a topic and all of its descendants (unlimited depth, capped at 100 levels as a safety net).
 * @param {string} param placeholder of the root topic id, e.g. "$1"
 */
export const SUBTREE = (param) => `WITH RECURSIVE sub AS (SELECT id, 0 AS d FROM topics WHERE id=${param}
  UNION ALL SELECT t.id, sub.d + 1 FROM topics t JOIN sub ON t.parent_id = sub.id WHERE sub.d < 100) SELECT id FROM sub`;

/** Names from the root category down to the given topic, e.g. ["Server", "Windows", "Updates"]. */
export async function topicPath(id) {
  const rows = await all(`WITH RECURSIVE p AS (SELECT id, parent_id, name, 0 AS d FROM topics WHERE id=$1
    UNION ALL SELECT t.id, t.parent_id, t.name, p.d + 1 FROM topics t JOIN p ON t.id = p.parent_id WHERE p.d < 100)
    SELECT name FROM p ORDER BY d DESC`, [id]);
  return rows.map((r) => r.name);
}

/** True if `candidate` is `id` itself or lies below it, so moving `id` under `candidate` would create a loop. */
export async function isInSubtree(id, candidate) {
  return !!(await one(`SELECT 1 FROM (${SUBTREE("$1")}) s WHERE s.id=$2`, [id, candidate]));
}

// Turns user input into a prefix tsquery: "conditional acc" -> conditional:* & acc:*
export function tsQuery(input) {
  const words = String(input || "").toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return words.slice(0, 8).map((w) => `${w}:*`).join(" & ");
}

export async function search(input, limit = 30, [open, close] = ["[[", "]]"]) {
  const tq = tsQuery(input);
  if (!tq) return [];
  return all(`SELECT e.id, e.title, e.type, e.topic_id, e.tags, e.updated_at,
      ts_headline('simple', e.body, to_tsquery('simple', $1), $3) AS snip
    FROM entries e WHERE e.search @@ to_tsquery('simple', $1)
    ORDER BY ts_rank(e.search, to_tsquery('simple', $1), 1) DESC, e.updated_at DESC LIMIT $2`,
  [tq, limit, `StartSel=${open}, StopSel=${close}, MaxWords=22, MinWords=8, MaxFragments=1, FragmentDelimiter=" … "`]);
}

export async function listEntries({ topic, deep, type, tag, pinned, pii, sort, limit } = {}) {
  const where = [], args = [];
  const arg = (v) => { args.push(v); return "$" + args.length; };
  if (topic) where.push(deep ? `topic_id IN (${SUBTREE(arg(+topic))})` : `topic_id=${arg(+topic)}`);
  if (type) where.push(`type=${arg(String(type))}`);
  if (tag) where.push(`tags ? ${arg(String(tag).toLowerCase())}`);
  if (pinned) where.push("pinned");
  if (pii) where.push("pii > 0");
  const order = sort === "title" ? "lower(title)" : "updated_at DESC";
  const lim = Math.min(Math.max(+limit || 200, 1), 500);
  const rows = await all(`SELECT id, topic_id, title, type, tags, meta, pinned, pii, created_at, updated_at FROM entries
    ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${order} LIMIT ${lim}`, args);
  return rows.map(rowToEntry);
}

export async function getEntry(id) {
  return rowToEntry(await one("SELECT * FROM entries WHERE id=$1", [id]));
}

export async function deleteEntry(id) {
  const r = await one("DELETE FROM entries WHERE id=$1 RETURNING title", [id]);
  return r;
}

export async function insertTopic(cl, { parent_id = null, name, icon = "folder", description = "", sort = null }) {
  const s = sort ?? (await cl.query("SELECT COALESCE(MAX(sort), 0) + 1 AS s FROM topics WHERE parent_id IS NOT DISTINCT FROM $1", [parent_id])).rows[0].s;
  return (await cl.query("INSERT INTO topics (parent_id, name, icon, description, sort) VALUES ($1,$2,$3,$4,$5) RETURNING *",
    [parent_id, String(name).slice(0, 120), String(icon).slice(0, 40), String(description).slice(0, 500), s])).rows[0];
}

export async function stats() {
  const [total, topics, pii, week] = await Promise.all([
    one("SELECT COUNT(*)::int AS n FROM entries"),
    one("SELECT COUNT(*)::int AS n FROM topics"),
    one("SELECT COUNT(*)::int AS n FROM entries WHERE pii > 0"),
    one("SELECT COUNT(*)::int AS n FROM entries WHERE updated_at >= now() - interval '7 days'"),
  ]);
  const byType = await all("SELECT type, COUNT(*)::int AS n FROM entries GROUP BY type");
  const tags = await all("SELECT t AS tag, COUNT(*)::int AS n FROM entries, jsonb_array_elements_text(tags) AS t GROUP BY t ORDER BY n DESC LIMIT 24");
  return { total: total.n, topics: topics.n, pii: pii.n, week: week.n, byType, tags };
}

// Restores a JSON export (adds, never overwrites). Accepts exports from KnowYourDoc and from it-wissen style tools.
export async function importData(data, userId) {
  if (!Array.isArray(data.topics) || !Array.isArray(data.entries)) throw new Error("Ungültige Datei");
  if (data.entries.length > 20_000) throw new Error("Zu viele Einträge für einen Import");
  return tx(async (cl) => {
    const map = {};
    const pending = [...data.topics];
    // Parents first, in as many rounds as the tree is deep
    for (let round = 0; round < 10 && pending.length; round++) {
      for (let i = pending.length - 1; i >= 0; i--) {
        const t = pending[i];
        if (t.parent_id && !map[t.parent_id]) continue;
        const parent = t.parent_id ? map[t.parent_id] : null;
        const ex = (await cl.query("SELECT id FROM topics WHERE name=$1 AND parent_id IS NOT DISTINCT FROM $2", [t.name, parent])).rows[0];
        map[t.id] = ex ? ex.id : (await insertTopic(cl, { parent_id: parent, name: t.name, icon: t.icon || "folder", description: t.description || "", sort: t.sort || 0 })).id;
        pending.splice(i, 1);
      }
    }
    // Images keep their id, so links like /uploads/<id> in the entries keep working
    for (const u of Array.isArray(data.uploads) ? data.uploads : []) {
      if (!/^[A-Za-z0-9_-]{10,64}$/.test(u.id || "") || !/^image\/(png|jpeg|gif|webp)$/.test(u.mime || "")) continue;
      const buf = Buffer.from(String(u.data || ""), "base64");
      if (!buf.length || buf.length > 10 * 1024 * 1024) continue;
      await cl.query("INSERT INTO uploads (id, mime, size, data, filename, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING",
        [u.id, u.mime, buf.length, buf, String(u.filename || "").slice(0, 200), userId]);
    }
    let n = 0;
    for (const e of data.entries) {
      if (!map[e.topic_id]) continue;
      await saveEntry(null, { ...e, topic_id: map[e.topic_id] }, userId, { noVersion: true, client: cl });
      n++;
    }
    return n;
  });
}

export async function exportData() {
  const topics = await all("SELECT id, parent_id, name, icon, description, sort FROM topics ORDER BY parent_id NULLS FIRST, sort");
  const entries = (await all("SELECT id, topic_id, title, type, body, tags, meta, pinned, created_at, updated_at FROM entries ORDER BY id")).map(rowToEntry);
  const uploads = (await all("SELECT id, mime, filename, data FROM uploads ORDER BY created_at"))
    .map((u) => ({ id: u.id, mime: u.mime, filename: u.filename, data: u.data.toString("base64") }));
  return { app: "knowyourdoc", version: 1, exported_at: new Date().toISOString(), topics, entries, uploads };
}
