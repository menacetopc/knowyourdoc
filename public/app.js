// KnowYourDoc web interface: a small single-page app without build step.
// Routing works with the URL hash (#/e/12, #/t/3 …). All data comes from /api (see server/src/routes).
import { icon, ICON_NAMES } from "/icons.js";
import { TYPES, TYPE_NAMES } from "/types.js";
import { scanAll, normalizeName, sha256, setExtraAllowedDomains } from "/pii.js";
import { viewSettingsPage } from "/settings.js";

const { Editor, DOMPurify, marked } = window.KBVendor;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const main = $("#main");

// ---------------- State & API ----------------
const S = { tree: [], open: new Set(JSON.parse(localStorage.getItem("kb-open") || "[]")), stats: null, watch: [], me: null, dirty: false, graph: null };

/**
 * Calls the JSON API. Adds the CSRF header the server expects for writes,
 * sends the user to the login page when the session has expired and to the
 * profile page when MFA is mandatory but not set up yet.
 */
async function api(path, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const res = await fetch("/api" + path, {
    method: opts.method || "GET",
    headers: { "x-kyd": "1", ...(opts.body && !isForm ? { "content-type": "application/json" } : {}) },
    body: opts.body ? (isForm ? opts.body : JSON.stringify(opts.body)) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { location.href = "/login"; throw new Error("Nicht angemeldet"); }
  if (res.status === 403 && data.code === "2fa_required" && !location.hash.startsWith("#/settings/profile")) {
    location.hash = "#/settings/profile"; throw new Error(data.error);
  }
  if (!res.ok) throw new Error(data.error || "Fehler " + res.status);
  return data;
}
const canWrite = () => S.me && S.me.role !== "reader";
const isAdmin = () => S.me && S.me.role === "admin";
async function loadTree() { S.tree = await api("/tree"); renderSide(); }
const topic = (id) => S.tree.find((t) => t.id === +id);
const children = (id) => S.tree.filter((t) => t.parent_id === +id);
const roots = () => S.tree.filter((t) => !t.parent_id);
function topicPath(id) { const out = []; let t = topic(id); while (t && out.length < 100) { out.unshift(t); t = t.parent_id ? topic(t.parent_id) : null; } return out; }
/** Ids of a topic and everything below it (unlimited depth). */
function subtreeIds(id) { const out = [+id]; for (const c of children(id)) out.push(...subtreeIds(c.id)); return out; }
const topicLabel = (id) => topicPath(id).map((t) => t.name).join(" / ");
function deepCount(id) { return (topic(id)?.count || 0) + children(id).reduce((s, c) => s + deepCount(c.id), 0); }

function toast(msg, err = false) {
  const t = $("#toast"); t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false;
  clearTimeout(t._h); t._h = setTimeout(() => (t.hidden = true), 2600);
}
const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";
const relTime = (iso) => {
  if (!iso) return ""; const d = (Date.now() - new Date(iso)) / 1000;
  if (d < 60) return "gerade eben"; if (d < 3600) return `vor ${Math.floor(d / 60)} min`; if (d < 86400) return `vor ${Math.floor(d / 3600)} h`;
  if (d < 86400 * 7) return `vor ${Math.floor(d / 86400)} T.`; return fmtDate(iso);
};
const typeBadge = (type) => {
  const T = TYPES[type] || TYPES.Notiz;
  return `<span class="tbadge" style="color:${T.color};border-color:${T.color}55;background:${T.color}14">${icon(T.icon)}${esc(type)}</span>`;
};

// ---------------- Modal ----------------
function modal(html, onMount) {
  const m = $("#modal"); m.innerHTML = `<div class="modal-box fade">${html}</div>`; m.hidden = false;
  const close = () => { m.hidden = true; m.innerHTML = ""; };
  m.onclick = (e) => { if (e.target === m) close(); };
  $$("[data-close]", m).forEach((b) => (b.onclick = close));
  onMount?.(m, close);
  return close;
}
function confirmBox(title, text, okLabel = "OK", danger = false) {
  return new Promise((res) => {
    modal(`<h3>${title}</h3><p>${text}</p><div class="row-actions"><button class="btn ghost" data-close>Abbrechen</button><button class="btn ${danger ? "p" : "p"}" id="okb">${okLabel}</button></div>`,
      (m, close) => { $("#okb", m).onclick = () => { close(); res(true); }; $$("[data-close]", m).forEach((b) => b.addEventListener("click", () => res(false))); });
  });
}

// ---------------- Sidebar ----------------
function renderSide() {
  const r = location.hash;
  const on = (h) => (r === h ? " on" : "");
  const curTopic = (r.match(/^#\/t\/(\d+)/) || [])[1];
  const typeLinks = TYPE_NAMES.map((t) => `<a class="nav-a${on("#/type/" + t)}" href="#/type/${t}"><span class="type-dot" style="background:${TYPES[t].color}"></span>${t}</a>`).join("");
  const warn = S.stats?.pii || 0;
  $("#side").innerHTML = `
    <a class="nav-a${on("#/") || on("")}" href="#/">${icon("home")} Dashboard</a>
    <a class="nav-a${on("#/pinned")}" href="#/pinned">${icon("pin")} Angepinnt</a>
    <a class="nav-a${on("#/recent")}" href="#/recent">${icon("history")} Zuletzt bearbeitet</a>
    ${warn ? `<a class="nav-a${on("#/warnings")}" href="#/warnings">${icon("alert")} Datenschutz-Warnungen <span class="n warn">${warn}</span></a>` : ""}
    <div class="nav-h"><span>Themen</span><button title="Neue Kategorie" id="addCat">${icon("plus")}</button></div>
    ${roots().map((t) => navNode(t, curTopic, 0)).join("")}
    <div class="nav-h"><span>Typen</span></div>
    ${typeLinks}
    <div class="nav-h"><span>System</span></div>
    ${canWrite() ? `<a class="nav-a${on("#/import")}" href="#/import">${icon("upload")} Import</a>` : ""}
    <a class="nav-a${r.startsWith("#/settings") ? " on" : ""}" href="#/settings/profile">${icon("gear")} Einstellungen</a>`;
  $$("[data-tw]").forEach((tw) => tw.addEventListener("click", (e) => {
    e.preventDefault(); e.stopPropagation();
    const id = +tw.dataset.tw; S.open.has(id) ? S.open.delete(id) : S.open.add(id);
    localStorage.setItem("kb-open", JSON.stringify([...S.open])); renderSide();
  }));
  $("#addCat").onclick = () => canWrite() ? topicDialog({ parent_id: null }) : toast("Du hast nur Leserechte.", true);
}

/** One sidebar node with its subtopics, recursively. Categories show their icon, deeper levels only a twisty. */
function navNode(t, curTopic, depth) {
  const kids = children(t.id);
  const open = S.open.has(t.id) || (curTopic && topicPath(curTopic).some((p) => p.id === t.id && p.id !== +curTopic)) || (curTopic == t.id && kids.length);
  const tw = kids.length ? `<svg class="tw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" data-tw="${t.id}"><path d="M9 6l6 6-6 6"/></svg>` : `<span class="tw"></span>`;
  const head = `<a class="nav-a cat${depth ? " sub" : ""}${open ? " open" : ""}${curTopic == t.id ? " on" : ""}" href="#/t/${t.id}" data-cat="${t.id}">
    ${depth === 0 ? tw + `<span class="cat-ic">${icon(t.icon)}</span>` : tw}<span>${esc(t.name)}</span><span class="n">${(kids.length ? deepCount(t.id) : t.count) || ""}</span></a>`;
  return head + (kids.length ? `<div class="subs">${kids.map((c) => navNode(c, curTopic, depth + 1)).join("")}</div>` : "");
}

// ---------------- Router ----------------
const routes = [
  [/^#?\/?$/, viewDashboard],
  [/^#\/t\/(\d+)$/, viewTopic],
  [/^#\/e\/(\d+)$/, viewEntry],
  [/^#\/e\/(\d+)\/edit$/, (id) => viewEditor(+id)],
  [/^#\/new(?:\?(.*))?$/, (q) => viewEditor(null, new URLSearchParams(q || ""))],
  [/^#\/type\/(\w+)$/, (t) => viewList({ type: t }, t, TYPES[t]?.hint)],
  [/^#\/tag\/(.+)$/, (t) => viewList({ tag: decodeURIComponent(t) }, "#" + decodeURIComponent(t), "Alle Einträge mit diesem Tag")],
  [/^#\/pinned$/, () => viewList({ pinned: 1 }, "Angepinnt", "Deine wichtigsten Einträge")],
  [/^#\/recent$/, () => viewList({ limit: 60 }, "Zuletzt bearbeitet", "Die letzten 60 Änderungen")],
  [/^#\/warnings$/, () => viewList({ pii: 1 }, "Datenschutz-Warnungen", "Einträge, in denen der Check mögliche Kundendaten gefunden hat")],
  [/^#\/settings(?:\/([a-z]+))?(?:\?.*)?$/, (tab) => viewSettingsPage(ctx(), tab || "profile")],
  [/^#\/import$/, viewImport],
];
let lastHash = location.hash;
async function route() {
  if (S.dirty) {
    if (!(await confirmBox("Ungespeicherte Änderungen", "Willst du die Seite wirklich verlassen? Deine Änderungen gehen verloren.", "Verlassen", true))) {
      history.replaceState(null, "", lastHash); return;
    }
    S.dirty = false;
  }
  lastHash = location.hash;
  document.body.classList.remove("nav-open");
  const h = location.hash || "#/";
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      renderSide();
      main.innerHTML = `<div class="wrap"><div class="empty" style="border:0">Lädt …</div></div>`;
      try { await fn(...m.slice(1)); } catch (e) { main.innerHTML = `<div class="wrap"><div class="empty">${esc(e.message)}</div></div>`; }
      main.focus({ preventScroll: true }); window.scrollTo(0, 0); bindTilt();
      return;
    }
  }
  main.innerHTML = `<div class="wrap"><div class="empty">Seite nicht gefunden. <a href="#/">Zum Dashboard</a></div></div>`;
}
window.addEventListener("hashchange", route);
window.addEventListener("beforeunload", (e) => { if (S.dirty) { e.preventDefault(); e.returnValue = ""; } });

// ---------------- 3D Tilt ----------------
function bindTilt() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || matchMedia("(hover: none)").matches) return;
  $$(".tilt").forEach((el) => {
    el.onmousemove = (e) => {
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.transform = `perspective(800px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg) translateY(-3px)`;
    };
    el.onmouseleave = () => (el.style.transform = "");
  });
}

// ---------------- Entry rows ----------------
function entryRow(e, showPath = true) {
  return `<a class="erow" href="#/e/${e.id}">
    ${typeBadge(e.type)}
    <span><span class="et">${esc(e.title)}</span>${showPath ? `<span class="ep">${esc(topicLabel(e.topic_id))}</span>` : ""}</span>
    <span class="etags">${e.pii ? `<span class="warnpill" title="Mögliche Kundendaten">${icon("alert")}${e.pii}</span>` : ""}${(e.tags || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}${e.pinned ? `<span class="chip">${icon("pin")}</span>` : ""}</span>
    <span class="edate">${relTime(e.updated_at)}</span></a>`;
}
function entryListWithFilter(container, entries, showPath = true) {
  const types = [...new Set(entries.map((e) => e.type))];
  let active = null;
  const draw = () => {
    const list = active ? entries.filter((e) => e.type === active) : entries;
    container.innerHTML = (types.length > 1 ? `<div class="filters"><button class="fchip${!active ? " on" : ""}" data-f="">Alle <b>${entries.length}</b></button>${types.map((t) =>
      `<button class="fchip${active === t ? " on" : ""}" data-f="${t}"><span class="type-dot" style="background:${TYPES[t]?.color}"></span>${t} ${entries.filter((e) => e.type === t).length}</button>`).join("")}</div>` : "") +
      (list.length ? `<div class="elist">${list.map((e) => entryRow(e, showPath)).join("")}</div>` : `<div class="empty">Noch keine Einträge.</div>`);
    $$("[data-f]", container).forEach((b) => (b.onclick = () => { active = b.dataset.f || null; draw(); }));
  };
  draw();
}

// ---------------- Views ----------------
async function viewDashboard() {
  const [stats, recent, pinned] = await Promise.all([api("/stats"), api("/entries?limit=8"), api("/entries?pinned=1&limit=6")]);
  S.stats = stats; renderSide();
  const hour = new Date().getHours();
  const greet = hour < 11 ? "Guten Morgen" : hour < 18 ? "Guten Tag" : "Guten Abend";
  main.innerHTML = `<div class="wrap fade">
    <section class="hero">
      <div class="hero-txt">
        <div class="eyebrow"><b>${esc(userHandle())}</b>:~$ ${greet.toLowerCase().replace(" ", "_")}</div>
        <h1>${esc(S.me?.company || "Wissen")}<span>.</span></h1>
        <div class="typed" id="typed"></div>
        <p class="lead">Baselines, Anleitungen und Learnings aus jedem Einsatz. Sortiert nach Thema, durchsuchbar und automatisch auf Kundendaten geprüft.</p>
        <div class="cta"><a class="btn p" href="#/new"><span class="plus">+</span> Neuer Eintrag</a><button class="btn" id="heroSearch">${icon("search")} Suchen <kbd>Ctrl K</kbd></button></div>
      </div>
      <div class="hero-3d" id="g3d"><span class="g-hint">ziehen · klicken · scrollen</span></div>
    </section>
    <div class="stats">
      <a href="#/recent"><b>${stats.total}</b><span>Einträge</span></a>
      <div><b>${stats.topics}</b><span>Themen</span></div>
      <a href="#/recent"><b>${stats.week}</b><span>Diese Woche bearbeitet</span></a>
      <a href="#/warnings" class="${stats.pii ? "warn" : ""}"><b>${stats.pii}</b><span>${stats.pii ? "Datenschutz-Warnungen" : "Alles anonym ✓"}</span></a>
    </div>
    <div class="sec-h"><h2>Schnell erfassen</h2></div>
    <div class="quick">${TYPE_NAMES.filter((t) => t !== "Notiz").map((t) => `<a class="qcard tilt" href="#/new?type=${t}">
      <span class="qi" style="background:${TYPES[t].color}1f;color:${TYPES[t].color}">${icon(TYPES[t].icon)}</span><b>${t}</b><small>${TYPES[t].hint}</small></a>`).join("")}</div>
    <div class="two">
      <div><div class="sec-h"><h2>Zuletzt bearbeitet</h2><a class="btn sm ghost" href="#/recent">Alle</a></div>
        ${recent.length ? `<div class="elist">${recent.map((e) => entryRow(e)).join("")}</div>` : `<div class="empty">Noch nichts erfasst.</div>`}</div>
      <div><div class="sec-h"><h2>Angepinnt</h2></div>
        ${pinned.length ? `<div class="elist">${pinned.map((e) => `<a class="erow" style="grid-template-columns:minmax(0,1fr) auto" href="#/e/${e.id}"><span><span class="et">${esc(e.title)}</span><span class="ep">${esc(topicLabel(e.topic_id))}</span></span>${typeBadge(e.type)}</a>`).join("")}</div>` : `<div class="empty">Pinne wichtige Einträge mit ${icon("pin")} an.</div>`}
        ${stats.tags.length ? `<div class="sec-h"><h2>Tags</h2></div><div class="cloud">${stats.tags.map((t) => `<a class="tag" href="#/tag/${encodeURIComponent(t.tag)}">${esc(t.tag)} · ${t.n}</a>`).join("")}</div>` : ""}
      </div>
    </div>
    <div class="sec-h"><h2>Themen</h2><button class="btn sm" id="newCat">${icon("plus")} Kategorie</button></div>
    <div class="grid">${roots().map(topicCard).join("")}</div>
  </div>`;
  $("#heroSearch").onclick = openPalette;
  $("#newCat").onclick = () => topicDialog({ parent_id: null });
  typeLoop($("#typed"), ["Conditional Access", "Intune & Autopilot", "Incident Response", "Backup & Restore", "UniFi & Firewalls", "Serverraum-Umzug"]);
  try {
    const { mountGraph } = await import("/graph3d.js");
    S.graph = mountGraph($("#g3d"), S.tree, (id) => (location.hash = "#/t/" + id));
  } catch (e) { $("#g3d").innerHTML = ""; console.warn(e); }
}
function topicCard(t) {
  const kids = children(t.id);
  return `<a class="tcard tilt" href="#/t/${t.id}"><span class="cnt">${deepCount(t.id)}<small>EINTR.</small></span>
    <span class="ic lift">${icon(t.icon)}</span><b class="lift">${esc(t.name)}</b><small>${esc(t.description || (kids.length + " Unterthemen"))}</small>
    ${kids.length ? `<span class="subchips">${kids.slice(0, 5).map((k) => `<span class="chip">${esc(k.name)}</span>`).join("")}${kids.length > 5 ? `<span class="chip">+${kids.length - 5}</span>` : ""}</span>` : ""}</a>`;
}
function typeLoop(el, words) {
  if (!el) return; let w = 0, i = 0, del = false;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = words[0]; return; }
  (function tick() {
    if (!document.body.contains(el)) return;
    const word = words[w]; i += del ? -1 : 1; el.textContent = word.slice(0, i);
    let wait = del ? 35 : 75;
    if (!del && i === word.length) { del = true; wait = 1700; } else if (del && i === 0) { del = false; w = (w + 1) % words.length; wait = 300; }
    setTimeout(tick, wait);
  })();
}

async function viewTopic(id) {
  const t = topic(id); if (!t) throw new Error("Thema nicht gefunden");
  S.open.add(t.parent_id || t.id); renderSide();
  const kids = children(id);
  const entries = await api(`/entries?topic=${id}${kids.length ? "&deep=1" : ""}`);
  const path = topicPath(id);
  main.innerHTML = `<div class="wrap fade">
    <div class="crumbs"><a href="#/">Dashboard</a>${path.map((p) => `${icon("chevron")}<a href="#/t/${p.id}">${esc(p.name)}</a>`).join("")}</div>
    <div class="ehead"><div style="display:flex;gap:16px;align-items:center">
        <span class="tcard" style="padding:0;width:58px;height:58px;display:grid;place-items:center;border-radius:16px;color:var(--red)">${icon(t.icon, "big")}</span>
        <div><h1 class="t">${esc(t.name)}<span class="dot">.</span></h1>${t.description ? `<p class="lead" style="margin-top:4px">${esc(t.description)}</p>` : ""}</div></div>
      <div class="row-actions">
        ${canWrite() ? `<a class="btn p" href="#/new?topic=${id}"><span class="plus">+</span> Eintrag</a>
        <button class="btn" id="addSub">${icon("plus")} Unterthema</button>
        <button class="btn" id="editT" title="Bearbeiten">${icon("edit")}</button><button class="btn danger" id="delT" title="Löschen">${icon("trash")}</button>` : ""}
      </div></div>
    ${kids.length ? `<div class="sec-h"><h2>Unterthemen</h2></div><div class="grid">${kids.map((k) => `<a class="tcard tilt" href="#/t/${k.id}"><span class="cnt">${deepCount(k.id)}<small>EINTR.</small></span>
       <span class="ic lift">${icon(k.icon)}</span><b class="lift">${esc(k.name)}</b><small>${k.last ? "Zuletzt " + relTime(k.last) : "Noch leer"}</small></a>`).join("")}</div>` : ""}
    <div class="sec-h"><h2>${kids.length ? "Alle Einträge" : "Einträge"}</h2></div>
    <div id="elist"></div></div>`;
  entryListWithFilter($("#elist"), entries, kids.length > 0);
  if (!canWrite()) return;
  $("#addSub").onclick = () => topicDialog({ parent_id: t.id });
  $("#editT").onclick = () => topicDialog(t);
  $("#delT").onclick = async () => {
    if (!(await confirmBox("Thema löschen?", `„${esc(t.name)}“ wird gelöscht. Das geht nur, wenn es leer ist.`, "Löschen", true))) return;
    try { await api("/topics/" + t.id, { method: "DELETE" }); toast("Thema gelöscht"); await loadTree(); location.hash = t.parent_id ? "#/t/" + t.parent_id : "#/"; }
    catch (e) { toast(e.message, true); }
  };
}

async function viewList(params, title, sub) {
  const entries = await api("/entries?" + new URLSearchParams(params));
  main.innerHTML = `<div class="wrap fade"><div class="crumbs"><a href="#/">Dashboard</a>${icon("chevron")}<span>${esc(title)}</span></div>
    <h1 class="t">${esc(title)}<span class="dot">.</span></h1>${sub ? `<p class="lead">${esc(sub)}</p>` : ""}
    <div style="margin-top:24px" id="elist"></div></div>`;
  entryListWithFilter($("#elist"), entries);
}

// Markdown rendern
function renderMd(md) {
  const html = DOMPurify.sanitize(marked.parse(md || "", { gfm: true, breaks: false }));
  const div = document.createElement("div"); div.className = "md"; div.innerHTML = html;
  const used = {};
  $$("h2,h3", div).forEach((h) => {
    let id = h.textContent.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "abschnitt";
    used[id] = (used[id] || 0) + 1; if (used[id] > 1) id += "-" + used[id]; h.id = id;
  });
  // Every code block gets a copy button (and shows its language, e.g. powershell)
  $$("pre", div).forEach((p) => {
    const lang = (p.querySelector("code")?.className.match(/language-([\w+-]+)/) || [])[1];
    if (lang) { const l = document.createElement("span"); l.className = "cl"; l.textContent = lang; p.appendChild(l); }
    const b = document.createElement("button"); b.className = "cp"; b.type = "button"; b.textContent = "kopieren"; b.title = "In die Zwischenablage kopieren"; p.appendChild(b);
  });
  $$("img", div).forEach((img) => { img.loading = "lazy"; img.addEventListener("click", () => window.open(img.src, "_blank", "noopener")); });
  $$("a[href^='http']", div).forEach((a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; });
  let idx = 0;
  $$("li", div).forEach((li) => {
    const cb = li.querySelector(":scope > input[type=checkbox]") || li.querySelector(":scope > p > input[type=checkbox]");
    if (!cb) return;
    li.classList.add("task"); cb.disabled = false; cb.dataset.idx = idx++;
    const span = document.createElement("span");
    [...li.childNodes].filter((n) => n !== cb && !(n.tagName === "P" && n.contains(cb))).forEach((n) => span.appendChild(n));
    if (li.querySelector(":scope > p")) { const p = li.querySelector(":scope > p"); p.remove(); [...p.childNodes].filter((n) => n !== cb).forEach((n) => span.prepend(n)); }
    li.innerHTML = ""; li.append(cb, span); if (cb.checked) li.classList.add("done");
  });
  return div;
}

async function viewEntry(id) {
  const e = await api("/entries/" + id);
  const path = topicPath(e.topic_id);
  const T = TYPES[e.type] || TYPES.Notiz;
  const metaHtml = (T.fields || []).filter(([k]) => e.meta?.[k]).map(([k, label]) => `<span class="kv"><span>${label}</span>${esc(e.meta[k])}</span>`).join("");
  main.innerHTML = `<div class="wrap fade">
    <div class="crumbs"><a href="#/">Dashboard</a>${path.map((p) => `${icon("chevron")}<a href="#/t/${p.id}">${esc(p.name)}</a>`).join("")}</div>
    <div class="ehead"><div style="flex:1;min-width:260px">${typeBadge(e.type)}
      <h1 class="t" style="margin-top:12px">${esc(e.title)}</h1>
      <div class="emeta">${metaHtml}${(e.tags || []).map((t) => `<a class="tag" href="#/tag/${encodeURIComponent(t)}">${esc(t)}</a>`).join("")}
        <span class="chip mono">bearbeitet ${relTime(e.updated_at)}</span></div></div>
      <div class="row-actions">
        ${canWrite() ? `<a class="btn p" href="#/e/${id}/edit">${icon("edit")} Bearbeiten</a>
        <button class="btn" id="pin" title="Anpinnen">${icon("pin")}${e.pinned ? " Gepinnt" : ""}</button>
        <button class="btn" id="dup" title="Duplizieren">${icon("copy")}</button>` : ""}
        <button class="btn" id="md" title="Als Markdown herunterladen">${icon("download")}</button>
        <button class="btn" id="ver" title="Versionen">${icon("history")}</button>
        ${canWrite() ? `<button class="btn danger" id="del" title="Löschen">${icon("trash")}</button>` : ""}
      </div></div>
    ${e.pii ? `<div class="banner">${icon("alert")}<span><b>${e.pii} mögliche Kundendaten gefunden.</b> Öffne den Editor, um sie zu prüfen und zu ersetzen.</span><a class="btn sm" style="margin-left:auto" href="#/e/${id}/edit">Prüfen</a></div>` : ""}
    <div class="elayout"><article id="body"></article><nav class="toc" id="toc"></nav></div></div>`;
  const md = renderMd(e.body); $("#body").appendChild(md);
  const hs = $$("h2,h3", md);
  $("#toc").innerHTML = hs.length > 1 ? `<b>Auf dieser Seite</b>${hs.map((h) => `<a href="javascript:void 0" data-to="${h.id}" style="${h.tagName === "H3" ? "padding-left:24px" : ""}">${esc(h.textContent)}</a>`).join("")}` : "";
  $$("[data-to]").forEach((a) => (a.onclick = () => document.getElementById(a.dataset.to)?.scrollIntoView({ behavior: "smooth" })));
  md.addEventListener("click", (ev) => {
    if (ev.target.classList.contains("cp")) {
      copyText(ev.target.parentElement.querySelector("code")?.innerText || ""); ev.target.textContent = "kopiert ✓";
      setTimeout(() => (ev.target.textContent = "kopieren"), 1400);
    }
  });
  md.addEventListener("change", async (ev) => {
    const cb = ev.target; if (cb.type !== "checkbox") return;
    if (!canWrite()) { cb.checked = !cb.checked; return toast("Du hast nur Leserechte.", true); }
    let n = -1; const idx = +cb.dataset.idx;
    e.body = e.body.replace(/^(\s*[-*+]\s+)\[( |x|X)\]/gm, (m, pre, st) => (++n === idx ? `${pre}[${cb.checked ? "x" : " "}]` : m));
    cb.closest("li").classList.toggle("done", cb.checked);
    try { await api("/entries/" + id, { method: "PUT", body: e }); } catch (er) { toast(er.message, true); }
  });
  $("#md").onclick = () => downloadMd(e);
  $("#ver").onclick = () => showVersions(e, id);
  if (!canWrite()) return;
  $("#pin").onclick = async () => { await api(`/entries/${id}/pin`, { method: "POST" }); toast(e.pinned ? "Nicht mehr angepinnt" : "Angepinnt"); route(); };
  $("#dup").onclick = async () => { const r = await api("/entries", { method: "POST", body: { ...e, title: e.title + " (Kopie)", pinned: false } }); await loadTree(); location.hash = `#/e/${r.id}/edit`; };
  $("#del").onclick = async () => {
    if (!(await confirmBox("Eintrag löschen?", `„${esc(e.title)}“ wird endgültig gelöscht, inklusive Versionen.`, "Löschen", true))) return;
    await api("/entries/" + id, { method: "DELETE" }); toast("Gelöscht"); await loadTree(); location.hash = "#/t/" + e.topic_id;
  };
}

/** Copies text; falls back to a hidden textarea where the Clipboard API is not available (plain http). */
function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  const ta = document.createElement("textarea"); ta.value = t; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta);
  ta.select(); document.execCommand("copy"); ta.remove();
}

// Plain text of an HTML fragment. DOMParser documents are inert (no scripts run,
// no resources load), so this is safe and complete, unlike regex tag stripping.
function htmlText(html) {
  return new DOMParser().parseFromString(String(html || ""), "text/html").body.textContent || "";
}

function downloadMd(e) {
  {
    // JSON.stringify yields a valid YAML double-quoted string (escapes backslashes, quotes, newlines)
    const y = (v) => JSON.stringify(String(v ?? ""));
    const fm = `---\ntitle: ${y(e.title)}\ntyp: ${e.type}\nthema: ${y(topicLabel(e.topic_id))}\ntags: [${(e.tags || []).map(y).join(", ")}]\n${Object.entries(e.meta || {}).map(([k, v]) => `${k}: ${y(v)}`).join("\n")}\n---\n\n`;
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([fm + e.body], { type: "text/markdown" }));
    a.download = e.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-") + ".md"; a.click();
  }
}

async function showVersions(e, id) {
  {
    const vs = await api(`/entries/${id}/versions`);
    modal(`<h3>Versionen</h3><p>Ältere Stände werden bei jeder Änderung automatisch gesichert.</p>
      ${vs.length ? vs.map((v) => `<div class="ver"><span><b>${esc(v.title)}</b><br><small class="mono" style="color:var(--mut)">${new Date(v.saved_at).toLocaleString("de-CH")}${v.saved_by ? " · " + esc(v.saved_by) : ""}</small></span>${canWrite() ? `<button class="btn sm" data-v="${v.id}">Wiederherstellen</button>` : ""}</div>`).join("") : `<div class="empty">Noch keine älteren Versionen.</div>`}
      <div class="row-actions"><button class="btn" data-close>Schliessen</button></div>`, (m, close) => {
      $$("[data-v]", m).forEach((b) => (b.onclick = async () => {
        const v = vs.find((x) => x.id === +b.dataset.v);
        await api("/entries/" + id, { method: "PUT", body: { ...e, title: v.title, body: v.body } }); close(); toast("Version wiederhergestellt"); route();
      }));
    });
  }
}

// ---------------- Editor ----------------
/** <option>s for every topic, indented by depth. `exclude` hides a subtree (used when moving a topic). */
function topicOptions(sel, exclude = []) {
  const out = [];
  const walk = (list, depth) => list.forEach((t) => {
    if (exclude.includes(t.id)) return;
    out.push(`<option value="${t.id}" ${+sel === t.id ? "selected" : ""}>${"\u00a0\u00a0\u00a0".repeat(depth)}${depth ? "└ " : ""}${esc(t.name)}</option>`);
    walk(children(t.id), depth + 1);
  });
  walk(roots(), 0);
  return out.join("");
}

async function viewEditor(id, q = new URLSearchParams()) {
  if (!canWrite()) throw new Error("Du hast nur Leserechte.");
  let e;
  if (id) e = await api("/entries/" + id);
  else {
    const type = TYPES[q.get("type")] ? q.get("type") : "Learning";
    const defTopic = q.get("topic") || (S.lastTopic && topic(S.lastTopic) ? S.lastTopic : children(roots()[0]?.id)[0]?.id || roots()[0]?.id);
    e = { title: q.get("title") || "", type, topic_id: +defTopic, tags: [], meta: {}, body: TYPES[type].body, pinned: false };
  }
  const ignored = new Set();
  main.innerHTML = `<div class="wrap fade">
    <div class="crumbs"><a href="#/">Dashboard</a>${icon("chevron")}<span>${id ? "Bearbeiten" : "Neuer Eintrag"}</span></div>
    <div class="ed"><div>
      <input class="ed-title" id="ft" placeholder="Titel, z. B. Outlook-Profil startet nicht nach Migration" value="${esc(e.title)}">
      <div class="frow">
        <div class="field" style="grid-column:1/-1"><label>Typ</label><div class="typesel" id="ftype">${TYPE_NAMES.map((t) =>
          `<button type="button" data-t="${t}" class="${t === e.type ? "on" : ""}" style="${t === e.type ? `color:${TYPES[t].color}` : ""}">${icon(TYPES[t].icon)}${t}</button>`).join("")}</div></div>
        <div class="field"><label>Thema</label><select class="inp" id="ftopic">${topicOptions(e.topic_id)}</select></div>
        <div class="field"><label>Tags (mit Komma)</label><input class="inp" id="ftags" value="${esc((e.tags || []).join(", "))}" placeholder="outlook, profil, migration"></div>
      </div>
      <div class="frow" id="fmeta"></div>
      <div class="ed-box" id="edbox"></div>
      <div class="savebar"><span class="st" id="st">${id ? "Gespeichert " + relTime(e.updated_at) : "Neu"}</span>
        <a class="btn ghost" href="${id ? "#/e/" + id : "#/"}" id="cancel">Abbrechen</a><button class="btn p" id="save">${icon("check")} Speichern <kbd style="background:rgba(0,0,0,.2);color:#fff;border-color:rgba(255,255,255,.3)">Ctrl S</kbd></button></div>
    </div>
    <aside class="pii" id="pii"></aside></div></div>`;

  let type = e.type;
  const drawMeta = () => {
    const f = TYPES[type].fields;
    $("#fmeta").innerHTML = f.map(([k, label, ph]) => `<div class="field"><label>${label}</label><input class="inp" data-meta="${k}" value="${esc(e.meta?.[k] || "")}" placeholder="${esc(ph)}"></div>`).join("");
    $("#fmeta").style.display = f.length ? "" : "none";
    $$("[data-meta]").forEach((i) => i.addEventListener("input", () => { e.meta[i.dataset.meta] = i.value; dirty(); }));
  };
  drawMeta();

  const editor = new Editor({
    el: $("#edbox"), height: "620px", initialEditType: "wysiwyg", previewStyle: "vertical", theme: "dark", language: "de-DE",
    initialValue: e.body || "", usageStatistics: false, autofocus: false, hideModeSwitch: false,
    toolbarItems: [["heading", "bold", "italic", "strike"], ["hr", "quote"], ["ul", "ol", "task", "indent", "outdent"], ["table", "image", "link"], ["code", "codeblock"]],
    placeholder: "Schreib hier … Bilder per Ctrl+V oder Drag & Drop einfügen.",
    hooks: {
      // Images from the toolbar, drag & drop or the clipboard are uploaded to the server, then linked in the text
      addImageBlobHook: async (blob, callback) => {
        try {
          if (blob.size > 10 * 1024 * 1024) throw new Error("Bilder dürfen höchstens 10 MB gross sein.");
          const fd = new FormData(); fd.append("file", blob, blob.name || "bild.png");
          $("#st").textContent = "Bild wird hochgeladen …";
          const r = await api("/uploads", { method: "POST", body: fd });
          callback(r.url, (blob.name || "Bild").replace(/\.[^.]+$/, ""));
          $("#st").textContent = "Bild eingefügt";
        } catch (er) { toast(er.message, true); }
        return false;
      },
    },
  });
  let ready = false; setTimeout(() => (ready = true), 300);
  const dirty = () => { if (!ready) return; S.dirty = true; $("#st").textContent = "Ungespeicherte Änderungen"; schedule(); };
  editor.on("change", dirty);
  $("#ft").addEventListener("input", dirty);
  $("#ftags").addEventListener("input", dirty);
  $("#ftopic").addEventListener("change", dirty);
  $$("#ftype button").forEach((b) => (b.onclick = async () => {
    const nt = b.dataset.t; if (nt === type) return;
    const cur = editor.getMarkdown().trim();
    const isTpl = !cur || TYPE_NAMES.some((t) => TYPES[t].body.trim() === cur);
    type = nt;
    $$("#ftype button").forEach((x) => { x.classList.toggle("on", x.dataset.t === nt); x.style.color = x.dataset.t === nt ? TYPES[nt].color : ""; });
    drawMeta();
    if (isTpl) editor.setMarkdown(TYPES[nt].body, false);
    else if (await confirmBox("Vorlage einfügen?", `Soll die Vorlage für „${nt}“ unter deinem Text angehängt werden?`, "Anhängen")) editor.setMarkdown(cur + "\n\n" + TYPES[nt].body, false);
    dirty();
  }));

  // --- Datenschutz-Check ---
  let findings = [], timer = 0;
  function collect() {
    const parts = [["title", $("#ft").value], ["tags", $("#ftags").value], ...$$("[data-meta]").map((i) => ["meta:" + i.dataset.meta, i.value]), ["body", editor.getMarkdown()]];
    return parts;
  }
  async function runScan() {
    const parts = collect(); const all = [];
    for (const [where, text] of parts) (await scanAll(text, S.watch)).forEach((f) => all.push({ ...f, where }));
    findings = all.filter((f) => !ignored.has(f.value));
    drawPii();
    $("#ft").classList.toggle("flag", findings.some((f) => f.where === "title" && f.severity === "hoch"));
    $$("[data-meta]").forEach((i) => i.classList.toggle("flag", findings.some((f) => f.where === "meta:" + i.dataset.meta && f.severity === "hoch")));
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(runScan, 350); }
  function drawPii() {
    const high = findings.filter((f) => f.severity === "hoch").length, mid = findings.filter((f) => f.severity === "mittel").length;
    const cls = high ? "bad" : mid ? "mid" : "ok";
    const where = (w) => w === "body" ? "Text" : w === "title" ? "Titel" : w === "tags" ? "Tags" : "Feld";
    $("#pii").innerHTML = `<div class="pii-h"><span class="ring ${cls}">${high + mid || "✓"}</span><span><b>${high ? "Kundendaten gefunden" : mid ? "Bitte prüfen" : "Sieht anonym aus"}</b>
      <small>${high ? `${high} kritisch${mid ? `, ${mid} zum Prüfen` : ""}` : mid ? `${mid} Hinweise` : "Live-Check läuft beim Schreiben"}</small></span></div>
      <div class="pii-list">${findings.length ? findings.map((f, i) => `<div class="pf"><span class="sv ${f.severity}"></span><span><b>${esc(f.label)} <small style="color:var(--dim);font-weight:500">· ${where(f.where)}</small></b><code title="${esc(f.value)}">${esc(f.value)}</code></span>
        <span class="acts"><button data-rep="${i}" title="Ersetzen durch ${esc(f.replacement)}">→ ${esc(f.replacement.length > 12 ? "ersetzen" : f.replacement)}</button><button data-ign="${i}" title="Ignorieren">${icon("x")}</button></span></div>`).join("")
        : `<div class="empty" style="margin:8px;padding:18px;font-size:13.5px">Keine E-Mails, IPs, Telefonnummern, Passwörter, Tenant-IDs oder Kundennamen gefunden.</div>`}</div>
      <div class="pii-f"><span>${S.watch.length} Kunden in deiner Liste</span>${findings.length ? `<button class="btn sm" id="repAll">Alle ersetzen</button>` : `<a href="#/settings">Liste pflegen</a>`}</div>`;
    $$("[data-rep]").forEach((b) => (b.onclick = () => replace([findings[+b.dataset.rep]])));
    $$("[data-ign]").forEach((b) => (b.onclick = () => { ignored.add(findings[+b.dataset.ign].value); runScan(); }));
    $("#repAll") && ($("#repAll").onclick = () => replace(findings.filter((f) => f.severity !== "info")));
  }
  function replace(list) {
    for (const f of list) {
      const sub = (s) => s.split(f.value).join(f.replacement);
      if (f.where === "body") editor.setMarkdown(sub(editor.getMarkdown()), false);
      else if (f.where === "title") $("#ft").value = sub($("#ft").value);
      else if (f.where === "tags") $("#ftags").value = sub($("#ftags").value);
      else { const inp = $(`[data-meta="${f.where.slice(5)}"]`); inp.value = sub(inp.value); e.meta[f.where.slice(5)] = inp.value; }
    }
    S.dirty = true; runScan(); toast(list.length > 1 ? `${list.length} Stellen ersetzt` : "Ersetzt");
  }
  runScan();

  async function save() {
    const data = {
      ...e, title: $("#ft").value.trim(), type, topic_id: +$("#ftopic").value, body: editor.getMarkdown(),
      tags: $("#ftags").value.split(",").map((s) => s.trim()).filter(Boolean),
      meta: Object.fromEntries($$("[data-meta]").map((i) => [i.dataset.meta, i.value.trim()]).filter(([, v]) => v)),
    };
    if (!data.title) { toast("Bitte einen Titel eingeben", true); $("#ft").focus(); return; }
    await runScan();
    const high = findings.filter((f) => f.severity === "hoch");
    if (high.length && !(await confirmBox("Mögliche Kundendaten", `Der Check hat ${high.length} kritische Stelle${high.length > 1 ? "n" : ""} gefunden (${[...new Set(high.map((f) => f.label))].join(", ")}). Trotzdem speichern?`, "Trotzdem speichern", true))) return;
    try {
      const r = id ? await api("/entries/" + id, { method: "PUT", body: data }) : await api("/entries", { method: "POST", body: data });
      S.dirty = false; S.lastTopic = data.topic_id; toast("Gespeichert"); await loadTree(); location.hash = "#/e/" + r.id;
    } catch (er) { toast(er.message, true); }
  }
  $("#save").onclick = save;
  const keyH = (ev) => { if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") { ev.preventDefault(); if (document.body.contains($("#save"))) save(); else removeEventListener("keydown", keyH); } };
  addEventListener("keydown", keyH);
  if (!id) $("#ft").focus();
}

// ---------------- Topic dialog ----------------
function topicDialog(t) {
  const isNew = !t.id; let ic = t.icon || "folder";
  modal(`<h3>${isNew ? (t.parent_id ? "Neues Unterthema" : "Neue Kategorie") : "Thema bearbeiten"}</h3>
    ${t.parent_id && isNew ? `<p>In „${esc(topic(t.parent_id)?.name)}“</p>` : ""}
    <div class="field"><label>Name</label><input class="inp" id="tn" value="${esc(t.name || "")}" placeholder="z. B. Exchange Online"></div>
    <div class="field" style="margin-top:12px"><label>Beschreibung</label><input class="inp" id="td" value="${esc(t.description || "")}" placeholder="optional"></div>
    ${!isNew ? `<div class="field" style="margin-top:12px"><label>Oberthema</label><select class="inp" id="tp"><option value="">– keine (Kategorie) –</option>${topicOptions(t.parent_id, subtreeIds(t.id))}</select></div>` : ""}
    <div class="field" style="margin-top:12px"><label>Icon</label><div class="icon-pick" id="ip">${ICON_NAMES.map((n) => `<button type="button" data-i="${n}" class="${n === ic ? "on" : ""}" title="${n}">${icon(n)}</button>`).join("")}</div></div>
    <div class="row-actions"><button class="btn ghost" data-close>Abbrechen</button><button class="btn p" id="tsave">Speichern</button></div>`, (m, close) => {
    $("#tn", m).focus();
    $$("[data-i]", m).forEach((b) => (b.onclick = () => { ic = b.dataset.i; $$("[data-i]", m).forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#tsave", m).onclick = async () => {
      const name = $("#tn", m).value.trim(); if (!name) return;
      const body = { name, description: $("#td", m).value.trim(), icon: ic, parent_id: isNew ? t.parent_id : ($("#tp", m).value ? +$("#tp", m).value : null) };
      try {
        const r = isNew ? await api("/topics", { method: "POST", body }) : await api("/topics/" + t.id, { method: "PUT", body });
        close(); await loadTree(); toast("Gespeichert"); location.hash = "#/t/" + (r.id || t.id); route();
      } catch (e) { toast(e.message, true); }
    };
  });
}

// ---------------- Settings (privacy tab, rendered inside settings.js) ----------------
async function viewPrivacySettings(root) {
  const st = await api("/settings"); S.watch = st.watchlist;
  root.innerHTML = `
    <div class="sec-h"><h2>Kundenliste für den Datenschutz-Check</h2></div>
    <div class="two"><div class="card">
      <p style="margin-top:0;color:var(--mut)">Trag hier die echten Namen deiner Kunden und Firmen ein, einen pro Zeile. Der Editor warnt dich, sobald einer davon in einem Eintrag vorkommt.
      <b style="color:var(--ink)">Gespeichert werden nur Fingerabdrücke (SHA-256), nie die Namen selbst.</b> Darum kann die Liste später nicht angezeigt werden.</p>
      <textarea class="inp" id="wl" placeholder="Muster Treuhand&#10;Beispiel Bau&#10;Kunde XY" ${canWrite() ? "" : "disabled"}></textarea>
      ${canWrite() ? `<div class="row-actions" style="margin-top:12px"><button class="btn" id="wlClear">Liste leeren</button><button class="btn p" id="wlAdd">Hinzufügen</button></div>` : ""}
    </div><div class="card"><b style="font-size:40px;font-weight:800;display:block;line-height:1" id="wlc">${S.watch.length}</b><span style="color:var(--mut)">Einträge in der Liste</span>
      <div class="field" style="margin-top:18px"><label>Name testen</label><input class="inp" id="wlt" placeholder="Ist dieser Name in der Liste?"></div><p id="wlr" style="margin:8px 0 0;color:var(--mut)"></p></div></div>
    <div class="sec-h"><h2>Was der Check sonst erkennt</h2></div>
    <div class="cloud">${["E-Mail-Adressen", "Telefonnummern (CH & intl.)", "Passwörter (passwort: …)", "API-Keys & Tokens", "Tenant-Domains (*.onmicrosoft.com)", "GUIDs / Tenant-IDs", "Öffentliche IPs", "Interne IPs (Hinweis)", "IPv6 & MAC", "Kunden-Domains & Hostnamen", "UNC-Pfade", "Firmennamen mit AG/GmbH", "Personen (Herr/Frau …)", "IBAN, AHV, Kreditkarten", "Adressen"].map((x) => `<span class="chip">${x}</span>`).join("")}</div>
  `;
  if (!canWrite()) return;
  $("#wlAdd").onclick = async () => {
    const names = $("#wl").value.split("\n").map(normalizeName).filter((n) => n.length >= 3);
    if (!names.length) return;
    const hashes = await Promise.all(names.map(sha256));
    const r = await api("/settings", { method: "PUT", body: { watchlist: [...S.watch, ...hashes] } });
    S.watch = [...new Set([...S.watch, ...hashes])]; $("#wl").value = ""; $("#wlc").textContent = S.watch.length; toast(`${names.length} Namen gespeichert (${r.count} total)`);
  };
  $("#wlClear").onclick = async () => {
    if (!(await confirmBox("Liste leeren?", "Alle gespeicherten Kunden-Fingerabdrücke werden entfernt.", "Leeren", true))) return;
    await api("/settings", { method: "PUT", body: { watchlist: [] } }); S.watch = []; $("#wlc").textContent = 0; toast("Liste geleert");
  };
  $("#wlt").oninput = async () => {
    const n = normalizeName($("#wlt").value); if (!n) { $("#wlr").textContent = ""; return; }
    const hit = S.watch.includes(await sha256(n)); $("#wlr").innerHTML = hit ? `<span style="color:var(--red2)">● In der Liste</span>` : "Nicht in der Liste";
  };
}

// ---------------- Import (Einfügen, HTML, PDF, Word, Markdown) ----------------
let pdfjs = null;
async function pdfToHtml(buf) {
  if (!pdfjs) { pdfjs = await import("/vendor/pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs"; }
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const lines = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n); const tc = await page.getTextContent();
    let cur = null;
    for (const it of tc.items) {
      if (!it.str && !it.hasEOL) continue;
      const y = Math.round(it.transform[5]), size = Math.round(Math.abs(it.transform[3]) || it.height || 10);
      if (!cur || Math.abs(cur.y - y) > size * 0.4) { cur = { y, size, text: "", page: n, x: null, end: 0 }; lines.push(cur); }
      if (it.str.trim() && cur.x == null) cur.x = it.transform[4];
      if (it.str) cur.end = Math.max(cur.end, it.transform[4] + (it.width || 0));
      cur.text += it.str; cur.size = Math.max(cur.size, size);
      if (it.hasEOL) cur = null;
    }
  }
  const real = lines.filter((l) => l.text.trim());
  const sizes = {}; real.forEach((l) => (sizes[l.size] = (sizes[l.size] || 0) + l.text.length));
  const body = +Object.entries(sizes).sort((a, b) => b[1] - a[1])[0]?.[0] || 10;
  const xs = {}; real.forEach((l) => { const k = Math.round(l.x || 0); xs[k] = (xs[k] || 0) + 1; });
  const margin = +Object.entries(xs).sort((a, b) => b[1] - a[1])[0]?.[0] || 0;
  const right = Math.max(...real.map((l) => l.end));
  let html = "", para = [], list = [], prev = null;
  const flushP = () => { if (para.length) html += `<p>${para.map(esc).join(" ")}</p>`; para = []; };
  const flushL = () => { if (list.length) html += `<ul>${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`; list = []; };
  for (const l of real) {
    const t = l.text.replace(/\s+/g, " ").trim();
    if (/^(Seite|Page)\s+\d+(\s*(von|of|\/)\s*\d+)?$/i.test(t)) continue;
    const gap = prev && prev.page === l.page ? prev.y - l.y : 0;
    if (l.size >= body * 1.15 && t.length < 120) {
      flushP(); flushL(); const lv = l.size >= body * 1.6 ? 1 : l.size >= body * 1.3 ? 2 : 3;
      html += `<h${lv}>${esc(t)}</h${lv}>`;
    } else if (/^([•▪●◦‣\-–*]|\d+[.)])\s+/.test(t) || ((l.x || 0) > margin + body * 1.2 && l.size <= body)) {
      // Aufzählung: Zeichen am Anfang oder eingerückt (Aufzählungszeichen als Grafik)
      flushP(); const txt = t.replace(/^([•▪●◦‣\-–*]|\d+[.)])\s+/, "");
      if (list.length && prev && prev.end > right * 0.85 && gap < l.size * 1.6 && Math.abs((l.x || 0) - (prev.x || 0)) < 2) list[list.length - 1] += " " + txt; else list.push(txt);
    } else {
      flushL(); if (gap > l.size * 1.8 || (prev && prev.end < right * 0.75)) flushP(); para.push(t);
    }
    prev = l;
  }
  flushP(); flushL();
  return html;
}
let mammothLib = null;
async function docxToHtml(buf) {
  if (!mammothLib) { await new Promise((res, rej) => { const sc = document.createElement("script"); sc.src = "/vendor/mammoth.browser.min.js"; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); }); mammothLib = window.mammoth; }
  return (await mammothLib.convertToHtml({ arrayBuffer: buf })).value;
}
let converter = null;
function htmlToMd(html) {
  if (!converter) {
    const el = document.createElement("div"); el.style.cssText = "position:absolute;left:-9999px;width:600px;height:200px;overflow:hidden";
    document.body.appendChild(el);
    converter = new Editor({ el, initialEditType: "wysiwyg", height: "200px", usageStatistics: false });
  }
  converter.setHTML(html || "", false);
  return converter.getMarkdown().replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// Schlägt Thema und Typ anhand von Stichworten vor
const KW = {
  "entra id & conditional access": ["conditional access", "entra", "azure ad", "aad", "mfa", "break-glass", "anmeldung", "sign-in", "legacy auth", "named location", "ca0"],
  "tenant-härtung": ["härtung", "secure score", "security defaults", "tenant", "dmarc", "dkim", "spf"],
  "exchange online": ["exchange", "postfach", "mailbox", "outlook", "smtp", "transport", "weiterleitung", "shared mailbox", "kalender", "owa", "ost", "pst"],
  "teams, sharepoint & onedrive": ["teams", "sharepoint", "onedrive", "freigabe", "site", "bibliothek", "sync"],
  "defender & purview": ["defender", "purview", "dlp", "alert", "edr", "antivirus", "safe links", "quarantäne"],
  "lizenzen": ["lizenz", "license", "business premium", "e3", "e5", "abo"],
  "intune": ["intune", "compliance", "konfigurationsprofil", "endpoint manager", "mdm", "app protection", "win32"],
  "autopilot": ["autopilot", "hash", "oobe", "esp", "enrollment status"],
  "jamf & apple business manager": ["jamf", "apple business", "abm", "dep", "mac", "iphone", "ipad", "ios"],
  "active directory & gpo": ["active directory", "gpo", "gruppenrichtlinie", "domain controller", "dc", "ad connect", "entra connect", "ou", "kerberos", "ldap"],
  "rds & fslogix": ["rds", "remotedesktop", "terminal", "fslogix", "session host", "profil-container", "rdweb", "gateway"],
  "hyper-v & virtualisierung": ["hyper-v", "vm", "virtuell", "vmware", "esxi", "snapshot", "checkpoint", "cluster"],
  "zertifikate": ["zertifikat", "certificate", "ssl", "tls", "pfx", "ca ", "let's encrypt"],
  "fernwartung": ["teamviewer", "anydesk", "fernwartung", "remote support", "splashtop", "rustdesk"],
  "unifi": ["unifi", "ubiquiti", "access point", "udm", "controller", "usg"],
  "firewalls & vpn": ["firewall", "vpn", "fortigate", "sophos", "ipsec", "wireguard", "openvpn", "port", "nat", "regel"],
  "dns & dhcp": ["dns", "dhcp", "a-record", "cname", "mx", "zone", "lease", "scope"],
  "incident response": ["incident", "angriff", "kompromittiert", "phishing", "ransomware", "vorfall", "forensik"],
  "härtung": ["härtung", "hardening", "laps", "bitlocker", "applocker", "baseline"],
  "audit & logs": ["audit", "log", "protokoll", "siem", "sign-in logs", "unified audit"],
  "backup-jobs": ["backup", "veeam", "sicherung", "job", "nas", "acronis", "repository"],
  "restore-tests": ["restore", "wiederherstell", "recovery", "rücksicherung"],
  "windows": ["windows", "win11", "win10", "update", "treiber", "bluescreen", "benutzerprofil", "registry", "cmd", "powershell"],
  "macos": ["macos", "mac", "finder", "keychain", "schlüsselbund"],
  "drucker & scanner": ["drucker", "printer", "scanner", "scan-to", "multifunktion", "toner", "druckwarteschlange", "spooler"],
  "onboarding neue firma": ["onboarding", "neue firma", "neuer kunde", "übernahme", "bestandsaufnahme"],
  "umzüge": ["umzug", "serverraum", "standortwechsel", "rack"],
  "migrationen": ["migration", "migrieren", "umstellung", "wechsel von"],
};
function suggestTopic(title, md) {
  const t = (title || "").toLowerCase(), b = (md || "").toLowerCase();
  let best = null, bestScore = 0;
  for (const top of S.tree.filter((x) => x.parent_id)) {
    const words = [...(KW[top.name.toLowerCase()] || []), ...top.name.toLowerCase().split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length > 3)];
    let sc = 0;
    for (const w of words) {
      const esc2 = w.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp("(^|[^\\p{L}\\p{N}])" + esc2 + (w.trim().length <= 4 ? "(?![\\p{L}\\p{N}])" : ""), "gu");
      sc += (t.match(re) || []).length * 4 + Math.min((b.match(re) || []).length, 6);
    }
    if (sc > bestScore) { bestScore = sc; best = top.id; }
  }
  return bestScore >= 2 ? best : null;
}
function suggestType(title, md) {
  const t = (title + "\n" + md).toLowerCase();
  if ((md.match(/^\s*[-*] \[[ x]\]/gim) || []).length >= 3 || /checkliste/.test(t)) return "Checkliste";
  if (/\bca0\d\d|policy|richtlinie/.test(title.toLowerCase())) return "Policy";
  if (/baseline|standard-set/.test(t)) return "Baseline";
  if (/ursache|lösung|problem|fehler|error/.test(t) && /ursache|lösung/.test(t)) return "Learning";
  if (/projekt|retro|umzug/.test(title.toLowerCase())) return "Projekt";
  return "Anleitung";
}

async function viewImport() {
  const st = await api("/settings"); S.watch = st.watchlist;
  const items = []; // {src, name, md, folder, company, sel, pii}
  main.innerHTML = `<div class="wrap fade"><div class="crumbs"><a href="#/">Dashboard</a>${icon("chevron")}<span>Import</span></div>
    <h1 class="t">Import<span class="dot">.</span></h1>
    <p class="lead">Übernimm bestehende Artikel aus jedem Tool (Hudu, IT Glue, Confluence, OneNote, Word, Webseiten …) per Kopieren & Einfügen oder als Datei. Jeder Artikel wird vorher in Markdown umgewandelt und auf Kundendaten geprüft. Du entscheidest, was übernommen wird.</p>
    <div class="banner" style="border-color:rgba(233,185,73,.5);background:rgba(233,185,73,.07)">${icon("alert")}<span>Übernimm nur Inhalte, die du verwenden darfst, und anonymisiere alles mit Warnung, bevor es gespeichert wird.</span></div>
    <div class="field" style="margin-top:22px;max-width:420px"><label>Quelle (optional)</label><input class="inp" id="isrc" placeholder="z. B. Hudu, Word-Doku, alte Notizen" list="isrcl"><datalist id="isrcl"><option>Hudu</option><option>IT Glue</option><option>Confluence</option><option>OneNote</option><option>Word</option><option>PDF</option><option>Webseite</option></datalist></div>
    <div class="two" style="margin-top:14px">
      <div class="card"><b style="font-size:18px">Artikel einfügen</b>
        <p style="color:var(--mut);margin:6px 0 14px;font-size:14px">Öffne den Artikel im Quell-Tool oder Browser, markiere den Inhalt und kopiere ihn (Ctrl+C). Dann hier klicken und mit Ctrl+V einfügen. Formatierung, Tabellen und Listen bleiben erhalten.</p>
        <div id="paste" contenteditable="true" class="inp" style="height:120px;overflow:auto;padding:10px 12px;color:var(--mut)" data-ph="1">Hier einfügen (Ctrl+V) …</div>
        <div class="field" style="margin-top:10px"><label>Titel</label><input class="inp" id="ptitle" placeholder="Titel des Artikels"></div>
        <div class="row-actions" style="margin-top:12px"><button class="btn p" id="padd">${icon("plus")} Zur Liste</button></div>
      </div>
      <div class="card"><b style="font-size:18px">Aus Dateien</b>
        <p style="color:var(--mut);margin:6px 0 14px;font-size:14px">PDF, Word (.docx), HTML, Markdown oder Text, mehrere auf einmal. Zum Beispiel ein als PDF oder HTML exportierter Artikel. Gescannte PDFs ohne Text gehen nicht.</p>
        <label class="btn" style="width:100%;justify-content:center;min-height:120px;border-style:dashed">${icon("upload")} Dateien wählen<input type="file" id="ff" multiple accept=".pdf,.docx,.html,.htm,.md,.markdown,.txt" hidden></label>
      </div>
    </div>
    <div id="prev"></div></div>`;

  const status = (t) => { $("#prev").innerHTML = `<div class="empty" style="margin-top:24px">${t}</div>`; };

  $("#paste").addEventListener("focus", (e) => { if (e.target.dataset.ph) { e.target.innerHTML = ""; delete e.target.dataset.ph; e.target.style.color = ""; } });
  $("#padd").onclick = async () => {
    const html = $("#paste").innerHTML.trim(); if (!html || $("#paste").dataset.ph) return toast("Zuerst einen Artikel einfügen", true);
    const name = $("#ptitle").value.trim() || ($("#paste").querySelector("h1,h2")?.textContent || "Importierter Artikel").trim();
    items.push({ src: "paste", kind: "Eingefügt", origin: srcName(), name, html, sel: true });
    $("#paste").innerHTML = ""; $("#ptitle").value = "";
    await prepare(); toast("Hinzugefügt. Du kannst weitere Artikel einfügen.");
  };

  const srcName = () => $("#isrc").value.trim();
  $("#ff").onchange = async (ev) => {
    const files = [...ev.target.files]; ev.target.value = "";
    for (const [k, f] of files.entries()) {
      status(`Lese ${esc(f.name)} … ${k + 1}/${files.length}`);
      const base = f.name.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").trim();
      try {
        let html = null, md = null, name = null;
        if (/\.pdf$/i.test(f.name)) { html = await pdfToHtml(new Uint8Array(await f.arrayBuffer())); if (!htmlText(html).trim()) { toast(`${f.name}: kein Text gefunden (gescannt?)`, true); continue; } }
        else if (/\.docx$/i.test(f.name)) html = await docxToHtml(await f.arrayBuffer());
        else if (/\.html?$/i.test(f.name)) { const txt = await f.text(); html = txt; name = (txt.match(/<title>([^<]+)<\/title>/i) || txt.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]; }
        else { md = await f.text(); name = (md.match(/^#\s+(.+)$/m) || [])[1]; }
        if (!name && html) name = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1];
        name = htmlText(name || base).replace(/\s+/g, " ").trim();
        items.push({ src: "file", kind: f.name.split(".").pop().toUpperCase(), origin: srcName(), name, html, md, sel: true });
      } catch (e) { toast(`${f.name}: ${e.message}`, true); }
    }
    await prepare();
  };

  async function prepare() {
    if (!items.length) return status("Keine Artikel gefunden.");
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (i % 10 === 0) status(`Wandle um und prüfe … ${i}/${items.length}`), await new Promise((r) => setTimeout(r));
      if (it.md == null) it.md = htmlToMd(it.html);
      if (it.findings) continue;
      it.md = it.md.replace(/^---[\s\S]*?---\s*/, "").trimStart();
      if (it.md.startsWith("# ") && it.md.split("\n")[0].slice(2).trim() === it.name) it.md = it.md.replace(/^#\s+.+\n+/, "");
      const f = await scanAll(it.name + "\n" + it.md, S.watch);
      it.pii = f.filter((x) => x.severity === "hoch").length; it.mid = f.filter((x) => x.severity === "mittel").length;
      it.findings = f;
      if (it.pii) it.sel = false;
      if (it.topic === undefined) { it.suggested = suggestTopic(it.name, it.md); it.topic = it.suggested; it.type = suggestType(it.name, it.md); }
    }
    drawPreview();
  }

  function drawPreview() {
    const n = items.filter((i) => i.sel).length;
    $("#prev").innerHTML = `<div class="sec-h"><h2>${items.length} Artikel bereit</h2>
        <div class="row-actions"><button class="btn sm" id="sa">Alle ohne Warnung</button><button class="btn sm" id="sn">Keine</button></div></div>
      <p style="color:var(--mut);margin:-4px 0 14px">Für jeden Artikel schlage ich anhand des Inhalts ein Thema und einen Typ vor. Prüf die Vorschläge und pass sie bei Bedarf an. Artikel ohne passenden Vorschlag landen in „Import“ und lassen sich später verschieben.</p>
      <div class="elist">${items.map((it, i) => `<div class="erow" style="grid-template-columns:28px minmax(0,1fr) auto;align-items:start">
        <input type="checkbox" data-s="${i}" ${it.sel ? "checked" : ""} style="width:18px;height:18px;accent-color:#e3342a;margin-top:4px">
        <span><span class="et">${esc(it.name)}</span><span class="ep">${esc(it.kind)}${it.origin ? " · " + esc(it.origin) : ""} · ${it.md.length} Zeichen ·
          ${it.pii ? `<span class="warnpill" title="${esc([...new Set(it.findings.map((f) => f.label))].join(", "))}">${icon("alert")}${it.pii} kritisch</span>` : it.mid ? `<span style="color:var(--warn)">${it.mid} prüfen</span>` : `<span style="color:var(--ok)">anonym ✓</span>`}</span>
          <span style="display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:8px;margin-top:10px">
            <select class="inp" data-tp="${i}" style="height:36px;font-size:13.5px">${it.topic ? "" : `<option value="" selected>${"\u2192"} Import (kein Vorschlag)</option>`}${topicOptions(it.topic)}</select>
            <select class="inp" data-ty="${i}" style="height:36px;font-size:13.5px">${TYPE_NAMES.map((t) => `<option ${t === it.type ? "selected" : ""}>${t}</option>`).join("")}</select>
          </span>${it.suggested ? `<span class="ep" style="margin-top:4px">Vorschlag: ${esc(topicLabel(it.suggested))}</span>` : ""}</span>
        <button class="btn sm ghost" data-p="${i}" type="button" title="Vorschau">${icon("eye")}</button></div>`).join("")}</div>
      <div class="savebar"><span class="st" id="ist">${n} ausgewählt</span><button class="btn p" id="go" ${n ? "" : "disabled"}>${icon("upload")} ${n} importieren</button></div>`;
    $$("[data-s]").forEach((c) => (c.onchange = () => { items[+c.dataset.s].sel = c.checked; const k = items.filter((i) => i.sel).length; $("#ist").textContent = k + " ausgewählt"; $("#go").innerHTML = `${icon("upload")} ${k} importieren`; $("#go").disabled = !k; }));
    $$("[data-tp]").forEach((x) => (x.onchange = () => (items[+x.dataset.tp].topic = x.value ? +x.value : null)));
    $$("[data-ty]").forEach((x) => (x.onchange = () => (items[+x.dataset.ty].type = x.value)));
    $$("[data-p]").forEach((b) => (b.onclick = (e) => {
      e.preventDefault(); const it = items[+b.dataset.p];
      modal(`<h3>${esc(it.name)}</h3>${it.findings.length ? `<p style="color:var(--red2)">${it.findings.filter((f) => f.severity !== "info").map((f) => `${esc(f.label)}: <code>${esc(f.value)}</code>`).join("<br>")}</p>` : ""}<div id="pv"></div><div class="row-actions"><button class="btn" data-close>Schliessen</button></div>`,
        (m) => $("#pv", m).appendChild(renderMd(it.md)));
    }));
    $("#sa").onclick = () => { items.forEach((i) => (i.sel = !i.pii)); drawPreview(); };
    $("#sn").onclick = () => { items.forEach((i) => (i.sel = false)); drawPreview(); };
    $("#go").onclick = runImport;
  }

  async function runImport() {
    const sel = items.filter((i) => i.sel);
    if (sel.some((i) => i.pii) && !(await confirmBox("Kundendaten in der Auswahl", `${sel.filter((i) => i.pii).length} ausgewählte Artikel haben kritische Funde. Trotzdem importieren? Sie werden unter „Datenschutz-Warnungen“ angezeigt.`, "Trotzdem", true))) return;
    $("#go").disabled = true;
    try {
      const fallback = {}; let done = 0, lastTopic = null;
      for (const it of sel) {
        let tid = it.topic;
        if (!tid) {
          const fname = "Import";
          if (!fallback[fname]) {
            const ex = roots().find((r) => r.name === fname);
            fallback[fname] = ex ? ex.id : (await api("/topics", { method: "POST", body: { name: fname, icon: "upload", description: "Importierte Artikel ohne passendes Thema, bitte einsortieren" } })).id;
          }
          tid = fallback[fname];
        }
        await api("/entries", { method: "POST", body: { title: it.name, type: it.type || "Anleitung", topic_id: tid, body: it.md,
          tags: ["import", ...(it.origin ? [it.origin.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")] : [])], meta: { quelle: [it.origin, it.kind].filter(Boolean).join(" · ") } } });
        lastTopic = tid;
        $("#ist").textContent = `Importiere … ${++done}/${sel.length}`;
      }
      const root = lastTopic;
      await loadTree(); toast(`${done} Artikel importiert`); location.hash = "#/t/" + root;
    } catch (e) { toast(e.message, true); $("#go").disabled = false; }
  }
}

// ---------------- Search palette ----------------
let pSel = 0, pItems = [];
function openPalette() { $("#palette").hidden = false; $("#pq").value = ""; $("#pq").focus(); drawPalette(""); }
function closePalette() { $("#palette").hidden = true; }
let pTimer;
async function drawPalette(q) {
  const ql = q.trim().toLowerCase();
  const tops = ql ? S.tree.filter((t) => t.name.toLowerCase().includes(ql)).slice(0, 5) : roots();
  let ents = [];
  if (ql.length >= 2) { try { ents = await api("/search?q=" + encodeURIComponent(q)); } catch { } }
  else if (!ql) ents = (await api("/entries?limit=6")).map((e) => ({ ...e, snip: topicLabel(e.topic_id) }));
  if ($("#pq").value !== q) return;
  pItems = [...ents.map((e) => ({ href: "#/e/" + e.id })), ...tops.map((t) => ({ href: "#/t/" + t.id })), ...(ql ? [{ href: "#/new?" + new URLSearchParams({ title: q }) }] : [])];
  pSel = 0; let i = 0;
  const hl = (s) => esc(s).replace(/\[\[/g, "<mark>").replace(/\]\]/g, "</mark>");
  $("#pres").innerHTML =
    (ents.length ? `<div class="pr-h">${ql ? "Einträge" : "Zuletzt"}</div>` + ents.map((e) => `<div class="pr" data-i="${i++}">${typeBadge(e.type)}<span><b>${esc(e.title)}</b><small>${ql ? hl(e.snip || "") : esc(e.snip)}</small></span></div>`).join("") : ql.length >= 2 ? `<div class="pr-h">Keine Einträge gefunden</div>` : "") +
    (tops.length ? `<div class="pr-h">Themen</div>` + tops.map((t) => `<div class="pr" data-i="${i++}"><span class="cat-ic">${icon(t.icon)}</span><span><b>${esc(t.name)}</b><small>${esc(topicLabel(t.id))}</small></span></div>`).join("") : "") +
    (ql ? `<div class="pr-h">Aktion</div><div class="pr" data-i="${i++}"><span class="cat-ic">${icon("plus")}</span><span><b>Neuer Eintrag „${esc(q)}“</b><small>Mit diesem Titel erstellen</small></span></div>` : "");
  markSel();
  $$("#pres .pr").forEach((el) => (el.onclick = () => go(+el.dataset.i)));
}
function markSel() { $$("#pres .pr").forEach((el) => el.classList.toggle("sel", +el.dataset.i === pSel)); $(`#pres .pr[data-i="${pSel}"]`)?.scrollIntoView({ block: "nearest" }); }
function go(i) { const it = pItems[i]; if (!it) return; closePalette(); location.hash = it.href; }
$("#pq").addEventListener("input", (e) => { clearTimeout(pTimer); pTimer = setTimeout(() => drawPalette(e.target.value), 140); });
$("#pq").addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { pSel = Math.min(pSel + 1, pItems.length - 1); markSel(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { pSel = Math.max(pSel - 1, 0); markSel(); e.preventDefault(); }
  else if (e.key === "Enter") go(pSel);
  else if (e.key === "Escape") closePalette();
});
$("#palette").addEventListener("click", (e) => { if (e.target.id === "palette") closePalette(); });
addEventListener("keydown", (e) => {
  const typing = /input|textarea|select/i.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); }
  else if (e.key === "/" && !typing && $("#palette").hidden) { e.preventDefault(); openPalette(); }
  else if (e.key === "Escape" && !$("#palette").hidden) closePalette();
});

// ---------------- Init ----------------
$("#menuBtn").innerHTML = icon("menu");
$("#menuBtn").onclick = () => document.body.classList.toggle("nav-open");
$("#setBtn").innerHTML = icon("gear");
$(".brand-ic").innerHTML = `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 4-5 4M12 17h7"/></svg>`;
$("#searchBtn").querySelector(".ic-search").innerHTML = icon("search");
$("#palette .ic-search").innerHTML = icon("search");
$("#searchBtn").onclick = openPalette;
// Shared helpers for settings.js
function ctx() { return { S, api, $, $$, esc, icon, toast, modal, confirmBox, main, relTime, fmtDate, loadTree, copyText, viewPrivacySettings, canWrite, isAdmin, renderSide }; }
const userHandle = () => ((S.me?.name || S.me?.email || "user").split(/[\s@]/)[0].toLowerCase() + "@" + (S.me?.company || "kb").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""));

function userMenu() {
  modal(`<h3>${esc(S.me.name || S.me.email)}</h3><p class="mono" style="margin-top:-6px">${esc(S.me.email)} · ${esc({ admin: "Admin", editor: "Editor", reader: "Leser" }[S.me.role])}</p>
    <div class="menu-list">
      <a class="btn" href="#/settings/profile" data-close>${icon("shield")} Profil & Sicherheit</a>
      <a class="btn" href="#/settings/claude" data-close>${icon("link")} Mit Claude verbinden</a>
      ${isAdmin() ? `<a class="btn" href="#/settings/users" data-close>${icon("users")} Benutzer</a><a class="btn" href="#/settings/general" data-close>${icon("gear")} Einstellungen</a>` : ""}
      <button class="btn danger" id="logout">${icon("x")} Abmelden</button>
    </div>`, (m) => {
    $("#logout", m).onclick = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); location.href = "/login"; };
  });
}

(async () => {
  try {
    [S.me] = await Promise.all([api("/me"), loadTree()]);
    document.title = `${S.me.company} · KnowYourDoc`;
    $("#brandName").textContent = S.me.company;
    document.body.classList.toggle("ro", !canWrite());
    $("#userBtn").textContent = (S.me.name || S.me.email).trim().charAt(0).toUpperCase();
    $("#userBtn").onclick = userMenu;
    const left = sessionStorage.getItem("kyd-backup-left");
    if (left !== null) { sessionStorage.removeItem("kyd-backup-left"); setTimeout(() => toast(`Backup-Code verwendet. Noch ${left} übrig. Erstelle unter Profil neue, wenn sie knapp werden.`, +left < 3), 600); }
    if (S.me.must_enroll_2fa && !location.hash.startsWith("#/settings/profile")) location.hash = "#/settings/profile";
    api("/settings").then((s) => { S.watch = s.watchlist; setExtraAllowedDomains(s.allowed_domains); }).catch(() => {});
    api("/stats").then((s) => { S.stats = s; renderSide(); }).catch(() => {});
    route();
  } catch (e) {
    main.innerHTML = `<div class="wrap"><div class="empty">Konnte nicht laden: ${esc(e.message)}</div></div>`;
  }
})();
