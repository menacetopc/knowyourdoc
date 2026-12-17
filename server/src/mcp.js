// MCP server (Streamable HTTP, JSON responses). Claude can search, read and (with a write token) create entries.
// Authentication: personal API token as "Authorization: Bearer kyd_…".
import { scanText } from "../../public/pii.js";
import { one, all } from "./db.js";
import { TYPES, saveEntry, topicPath, search, SUBTREE } from "./content.js";
import { settings } from "./settings.js";
import { audit } from "./audit.js";
import { VERSION } from "./config.js";

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const TOOLS = [
  { name: "kb_search", title: "Wissensdatenbank durchsuchen",
    description: "Volltextsuche in der IT-Wissensdatenbank (Learnings, Anleitungen, Policies, Baselines, Checklisten, Projekte). Liefert Treffer mit ID, Titel, Typ, Thema und Ausschnitt.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Suchbegriffe, z. B. 'drucker spooler'" }, limit: { type: "number", default: 10 } }, required: ["query"] },
    annotations: { readOnlyHint: true } },
  { name: "kb_get_entry", title: "Eintrag lesen",
    description: "Liest einen Eintrag vollständig (Markdown-Inhalt, Thema, Tags, Felder).",
    inputSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] }, annotations: { readOnlyHint: true } },
  { name: "kb_list_topics", title: "Themenbaum",
    description: "Listet alle Kategorien und Unterthemen mit ID und Anzahl Einträge.",
    inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "kb_list_entries", title: "Einträge auflisten",
    description: "Listet Einträge, optional gefiltert nach Thema (inkl. Unterthemen), Typ oder Tag. Neueste zuerst.",
    inputSchema: { type: "object", properties: { topic_id: { type: "number" }, type: { type: "string", enum: TYPES }, tag: { type: "string" }, limit: { type: "number", default: 25 } } },
    annotations: { readOnlyHint: true } },
  { name: "kb_create_entry", title: "Eintrag anlegen",
    description: "Legt einen neuen Eintrag an (nur mit Schreib-Token). Inhalt als Markdown. Der Datenschutz-Check läuft automatisch: Werden Kundendaten (E-Mails, IPs, Passwörter, Firmennamen …) gefunden, wird NICHT gespeichert, ausser allow_findings=true. Vorher anonymisieren!",
    inputSchema: { type: "object", properties: {
      title: { type: "string" }, topic_id: { type: "number", description: "ID aus kb_list_topics" },
      type: { type: "string", enum: TYPES }, body: { type: "string", description: "Markdown" },
      tags: { type: "array", items: { type: "string" } }, allow_findings: { type: "boolean", default: false } },
      required: ["title", "topic_id", "type", "body"] },
    annotations: { readOnlyHint: false, destructiveHint: false } },
];

const text = (t) => ({ content: [{ type: "text", text: typeof t === "string" ? t : JSON.stringify(t, null, 2) }] });
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
const rpcErr = (id, code, message) => json({ jsonrpc: "2.0", id, error: { code, message } }, id === null ? 400 : 200);

export async function handleMcp(c) {
  const user = c.get("user");
  if (!user || !user.token_id) {
    return new Response(JSON.stringify({ error: "API-Token fehlt. Erstelle einen unter Einstellungen → Mit Claude verbinden." }), {
      status: 401, headers: { "content-type": "application/json", "www-authenticate": 'Bearer realm="knowyourdoc"' },
    });
  }
  const req = c.req.raw;
  if (req.method === "GET") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  let msg;
  try { msg = await req.json(); } catch { return rpcErr(null, -32700, "Parse error"); }
  if (Array.isArray(msg)) return rpcErr(null, -32600, "Batch nicht unterstützt");
  if (msg.id === undefined || msg.id === null) return new Response(null, { status: 202 });

  const ok = (result) => json({ jsonrpc: "2.0", id: msg.id, result });
  const p = msg.params || {};
  const s = settings();
  switch (msg.method) {
    case "initialize":
      return ok({
        protocolVersion: PROTOCOLS.includes(p.protocolVersion) ? p.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "knowyourdoc", title: s.company_name || "KnowYourDoc", version: VERSION },
        instructions: s.mcp_instructions,
      });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: user.role === "reader" ? TOOLS.filter((t) => t.annotations.readOnlyHint) : TOOLS });
    case "tools/call":
      try { return ok(await callTool(c, user, p.name, p.arguments || {})); }
      catch (e) { return ok({ ...text("Fehler: " + e.message), isError: true }); }
    default: return rpcErr(msg.id, -32601, "Methode unbekannt: " + msg.method);
  }
}

async function callTool(c, user, name, a) {
  const label = async (tid) => (await topicPath(tid)).join(" / ");
  if (name === "kb_search") {
    const results = await search(a.query || "", Math.min(+a.limit || 10, 30), ["**", "**"]);
    if (!results.length) return text(`Keine Treffer für „${a.query}“.`);
    const out = [];
    for (const r of results) out.push({ id: r.id, titel: r.title, typ: r.type, thema: await label(r.topic_id), tags: r.tags, ausschnitt: r.snip, bearbeitet: r.updated_at });
    return text(out);
  }
  if (name === "kb_get_entry") {
    const e = await one("SELECT * FROM entries WHERE id=$1", [+a.id]);
    if (!e) throw new Error("Eintrag nicht gefunden");
    const head = `# ${e.title}\nTyp: ${e.type} · Thema: ${await label(e.topic_id)} · Tags: ${e.tags.join(", ") || "–"}\n` +
      Object.entries(e.meta || {}).map(([k, v]) => `${k}: ${v}`).join("\n") + `\nZuletzt bearbeitet: ${new Date(e.updated_at).toISOString()}\n\n`;
    return text(head + e.body);
  }
  if (name === "kb_list_topics") {
    const rows = await all("SELECT t.id, t.parent_id, t.name, (SELECT COUNT(*) FROM entries e WHERE e.topic_id=t.id)::int AS n FROM topics t ORDER BY t.sort, t.name");
    const lines = [];
    const walk = (parent, depth) => rows.filter((t) => t.parent_id === parent).forEach((t) => {
      lines.push(`${"  ".repeat(depth)}${t.id} ${t.name} (${t.n})`);
      walk(t.id, depth + 1);
    });
    walk(null, 0);
    return text(lines.join("\n") || "Noch keine Themen.");
  }
  if (name === "kb_list_entries") {
    const where = [], args = [];
    if (a.topic_id) { args.push(+a.topic_id); where.push(`topic_id IN (${SUBTREE("$" + args.length)})`); }
    if (a.type) { args.push(String(a.type)); where.push(`type=$${args.length}`); }
    if (a.tag) { args.push(String(a.tag).toLowerCase()); where.push(`tags ? $${args.length}`); }
    args.push(Math.min(+a.limit || 25, 100));
    const rows = await all(`SELECT id, title, type, topic_id, updated_at FROM entries ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY updated_at DESC LIMIT $${args.length}`, args);
    const out = [];
    for (const r of rows) out.push({ id: r.id, titel: r.title, typ: r.type, thema: await label(r.topic_id), bearbeitet: r.updated_at });
    return text(out.length ? out : "Keine Einträge.");
  }
  if (name === "kb_create_entry") {
    if (user.role === "reader") throw new Error("Dieser Token darf nur lesen.");
    const findings = scanText(`${a.title}\n${a.body}\n${(a.tags || []).join(" ")}`).filter((f) => f.severity !== "info");
    if (findings.length && !a.allow_findings) {
      return { ...text("Nicht gespeichert: Mögliche Kundendaten gefunden. Bitte anonymisieren und erneut senden:\n" +
        findings.map((f) => `- ${f.label}: "${f.value}" → Vorschlag: ${f.replacement}`).join("\n")), isError: true };
    }
    if (!(await one("SELECT id FROM topics WHERE id=$1", [+a.topic_id]))) throw new Error("Thema nicht gefunden. Nutze kb_list_topics.");
    const id = await saveEntry(null, { title: a.title, topic_id: +a.topic_id, type: a.type, body: a.body, tags: a.tags || [], meta: { quelle: "Claude (MCP)" } }, user.id);
    audit(c, "entry_created", `entry:${id}`, { via: "mcp" });
    return text(`Gespeichert als Eintrag ${id} in „${await label(+a.topic_id)}“.`);
  }
  throw new Error("Unbekanntes Tool: " + name);
}
