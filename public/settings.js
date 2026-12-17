// Settings area: everything an admin or user configures lives here, nothing needs a config file.
// Tabs: profile & security (MFA, backup codes, sessions, own data), Claude connection, privacy check,
// backup, and for admins: general settings, security policy, users, audit log.

/** Tabs shown in the settings navigation. `admin: true` tabs are only listed for admins. */
const TABS = [
  ["profile", "Profil & Sicherheit", "shield"],
  ["claude", "Mit Claude verbinden", "link"],
  ["privacy", "Datenschutz-Check", "eye"],
  ["backup", "Backup", "backup", true],
  ["general", "Allgemein", "gear", true],
  ["security", "Sicherheit", "lock", true],
  ["users", "Benutzer", "users", true],
  ["audit", "Audit-Log", "list", true],
];

export async function viewSettingsPage(ctx, tab) {
  const { S, main, icon, esc, isAdmin } = ctx;
  const tabs = TABS.filter((t) => !t[3] || isAdmin());
  if (!tabs.some((t) => t[0] === tab)) tab = "profile";
  main.innerHTML = `<div class="wrap fade"><div class="crumbs"><a href="#/">Dashboard</a>${icon("chevron")}<span>Einstellungen</span></div>
    <h1 class="t">Einstellungen<span class="dot">.</span></h1>
    ${S.me.must_enroll_2fa ? `<div class="banner">${icon("alert")}<span><b>MFA ist vorgeschrieben.</b> Richte unten die Zwei-Faktor-Anmeldung ein, danach kannst du die Wissensdatenbank nutzen.</span></div>` : ""}
    <nav class="stabs">${tabs.map(([k, label, ic, adm]) => `<a class="stab${k === tab ? " on" : ""}" href="#/settings/${k}">${icon(ic)}${esc(label)}${adm ? `<small>Admin</small>` : ""}</a>`).join("")}</nav>
    <div id="stab"></div></div>`;
  const root = ctx.$("#stab");
  const views = { profile, claude, privacy: (c, r) => c.viewPrivacySettings(r), backup, general, security, users, audit };
  await views[tab](ctx, root);
}

const card = (inner, extra = "") => `<div class="card" ${extra}>${inner}</div>`;
const field = (label, input, hint = "") => `<div class="field"><label>${label}</label>${input}${hint ? `<div class="hint">${hint}</div>` : ""}</div>`;
const roleName = (r) => ({ admin: "Admin", editor: "Editor", reader: "Leser" }[r] || r);

/** Shows the 10 backup codes once, with copy, download and print. */
function showBackupCodes(ctx, codes) {
  const { modal, esc, copyText, toast } = ctx;
  const text = codes.join("\n");
  modal(`<h3>Deine Backup-Codes</h3>
    <p>Jeder Code funktioniert <b>genau einmal</b>, wenn du dein Handy nicht zur Hand hast. Bewahre sie sicher auf, z. B. im Passwort-Manager oder ausgedruckt. Sie werden nur jetzt angezeigt.</p>
    <div class="codes">${codes.map((c) => `<code>${esc(c)}</code>`).join("")}</div>
    <div class="row-actions"><button class="btn" id="bcCopy">Kopieren</button><button class="btn" id="bcDl">Herunterladen</button><button class="btn" id="bcPrint">Drucken</button><button class="btn p" data-close>Gespeichert</button></div>`, (m) => {
    m.querySelector("#bcCopy").onclick = () => { copyText(text); toast("Kopiert"); };
    m.querySelector("#bcDl").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([`KnowYourDoc Backup-Codes (${new Date().toLocaleDateString("de-CH")})\nJeder Code ist einmal gültig.\n\n${text}\n`], { type: "text/plain" }));
      a.download = "knowyourdoc-backup-codes.txt"; a.click();
    };
    m.querySelector("#bcPrint").onclick = () => {
      const w = window.open("", "_blank", "noopener,width=480,height=640");
      if (!w) return toast("Popup blockiert", true);
      w.document.write(`<pre style="font:16px monospace">KnowYourDoc Backup-Codes\n\n${esc(text)}</pre>`); w.print();
    };
  });
}

/** Asks for the current password in a small dialog and resolves with it (or null). */
function askPassword(ctx, title, text) {
  return new Promise((res) => {
    ctx.modal(`<h3>${title}</h3><p>${text}</p>${field("Passwort", `<input class="inp" type="password" id="apw" autocomplete="current-password">`)}
      <div class="row-actions"><button class="btn ghost" data-close>Abbrechen</button><button class="btn p" id="aok">Weiter</button></div>`, (m, close) => {
      const inp = m.querySelector("#apw"); inp.focus();
      const ok = () => { const v = inp.value; close(); res(v); };
      m.querySelector("#aok").onclick = ok;
      inp.onkeydown = (e) => { if (e.key === "Enter") ok(); };
      m.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => res(null)));
    });
  });
}

// ---------------------------------------------------------------- Profile & security
async function profile(ctx, root) {
  const { S, api, esc, icon, toast, relTime, confirmBox } = ctx;
  const me = (S.me = await api("/me"));
  const sessions = await api("/me/sessions");
  root.innerHTML = `
    <div class="two">
      <div>
        <div class="sec-h"><h2>Zwei-Faktor-Anmeldung (MFA)</h2></div>
        ${card(me.totp_enabled
          ? `<p style="margin-top:0"><span class="okpill">${icon("check")} Aktiv</span> Bei jeder Anmeldung brauchst du zusätzlich einen Code aus deiner Authenticator-App.</p>
             <p style="color:var(--mut)">Backup-Codes übrig: <b style="color:${me.backup_codes_left < 3 ? "var(--red2)" : "var(--ink)"}">${me.backup_codes_left} von 10</b></p>
             <div class="row-actions"><button class="btn" id="newCodes">Neue Backup-Codes</button><button class="btn danger" id="mfaOff">MFA ausschalten</button></div>`
          : `<p style="margin-top:0">Schütze dein Konto mit einem zweiten Faktor. Du brauchst eine Authenticator-App, z. B. Microsoft Authenticator, Google Authenticator, Aegis oder 2FAS. Dazu bekommst du <b>10 Backup-Codes</b> für den Notfall.</p>
             <div id="mfaSetup"><button class="btn p" id="mfaOn">${icon("shield")} MFA einrichten</button></div>`)}
        <div class="sec-h"><h2>Profil</h2></div>
        ${card(`${field("E-Mail", `<input class="inp" value="${esc(me.email)}" disabled>`)}
          ${field("Name", `<input class="inp" id="pname" value="${esc(me.name || "")}">`)}
          <p style="color:var(--mut);margin:10px 0 0">Rolle: <b>${roleName(me.role)}</b></p>
          <div class="row-actions" style="margin-top:12px"><button class="btn p" id="saveName">Speichern</button></div>`)}
        <div class="sec-h"><h2>Passwort ändern</h2></div>
        ${card(`${field("Aktuelles Passwort", `<input class="inp" type="password" id="pwOld" autocomplete="current-password">`)}
          ${field("Neues Passwort", `<input class="inp" type="password" id="pwNew" autocomplete="new-password">`, "Mindestens 12 Zeichen. Andere Sitzungen werden danach abgemeldet.")}
          <div class="row-actions" style="margin-top:12px"><button class="btn p" id="savePw">Passwort ändern</button></div>`)}
      </div>
      <div>
        <div class="sec-h"><h2>Angemeldete Geräte</h2></div>
        ${card(`<div class="slist">${sessions.map((s) => `<div><b>${esc(shortAgent(s.user_agent))}</b>${s.current ? ` <span class="okpill">dieses Gerät</span>` : ""}<small>${esc(s.ip || "")} · seit ${relTime(s.created_at)}</small></div>`).join("")}</div>
          ${sessions.length > 1 ? `<div class="row-actions" style="margin-top:12px"><button class="btn" id="killSessions">Alle anderen abmelden</button></div>` : ""}`)}
        <div class="sec-h"><h2>Meine Daten</h2></div>
        ${card(`<p style="margin-top:0;color:var(--mut)">Lade alles herunter, was über dein Konto gespeichert ist: Profil, Anmeldungen, Tokens, Aktivitäten und deine Einträge (Auskunftsrecht nach DSG/DSGVO). Löschen kann ein Admin unter Benutzer.</p>
          <a class="btn" href="/api/me/export">${icon("download")} Meine Daten (JSON)</a>`)}
        <p style="color:var(--dim);font-size:13px;margin-top:18px">KnowYourDoc v${esc(me.version)}</p>
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  $("#saveName").onclick = async () => { await api("/me", { method: "PUT", body: { name: $("#pname").value } }); toast("Gespeichert"); };
  $("#savePw").onclick = async () => {
    try { await api("/me/password", { method: "PUT", body: { current: $("#pwOld").value, password: $("#pwNew").value } }); toast("Passwort geändert"); $("#pwOld").value = $("#pwNew").value = ""; }
    catch (e) { toast(e.message, true); }
  };
  $("#killSessions") && ($("#killSessions").onclick = async () => { await api("/me/sessions", { method: "DELETE" }); toast("Andere Sitzungen abgemeldet"); profile(ctx, root); });

  if (me.totp_enabled) {
    $("#newCodes").onclick = async () => {
      const pw = await askPassword(ctx, "Neue Backup-Codes", "Die alten Codes werden dabei ungültig. Bitte bestätige mit deinem Passwort.");
      if (pw === null) return;
      try { const r = await api("/me/backup-codes", { method: "POST", body: { password: pw } }); showBackupCodes(ctx, r.backup_codes); profile(ctx, root); }
      catch (e) { toast(e.message, true); }
    };
    $("#mfaOff").onclick = async () => {
      if (!(await confirmBox("MFA ausschalten?", "Dein Konto ist danach nur noch mit dem Passwort geschützt.", "Weiter", true))) return;
      const pw = await askPassword(ctx, "MFA ausschalten", "Bitte bestätige mit deinem Passwort.");
      if (pw === null) return;
      try { await api("/me/2fa/disable", { method: "POST", body: { password: pw } }); toast("MFA ausgeschaltet"); profile(ctx, root); }
      catch (e) { toast(e.message, true); }
    };
    return;
  }
  $("#mfaOn").onclick = async () => {
    const pw = await askPassword(ctx, "MFA einrichten", "Bitte bestätige mit deinem Passwort.");
    if (pw === null) return;
    let r;
    try { r = await api("/me/2fa/setup", { method: "POST", body: { password: pw } }); } catch (e) { return toast(e.message, true); }
    const { qrcode } = await import("/vendor/qrcode.mjs");
    const qr = qrcode(0, "M"); qr.addData(r.uri); qr.make();
    $("#mfaSetup").innerHTML = `<ol class="steps-list">
        <li>Öffne deine Authenticator-App und scanne diesen QR-Code:<div class="qr"><img alt="QR-Code für die Authenticator-App" src="${qr.createDataURL(5, 2)}"></div>
          <small>Kein Scan möglich? Schlüssel manuell eingeben: <code class="secret">${esc(r.secret.replace(/(.{4})/g, "$1 ").trim())}</code></small></li>
        <li>Gib den 6-stelligen Code aus der App ein:
          <div style="display:flex;gap:10px;margin-top:8px"><input class="inp code" id="mfaCode" inputmode="numeric" maxlength="6" placeholder="123456" style="max-width:180px"><button class="btn p" id="mfaConfirm">Aktivieren</button></div></li>
      </ol>`;
    $("#mfaCode").focus();
    const confirm = async () => {
      try {
        const res = await api("/me/2fa/enable", { method: "POST", body: { code: $("#mfaCode").value } });
        S.me.must_enroll_2fa = false;
        showBackupCodes(ctx, res.backup_codes);
        toast("MFA ist aktiv");
        profile(ctx, root);
      } catch (e) { toast(e.message, true); }
    };
    $("#mfaConfirm").onclick = confirm;
    $("#mfaCode").onkeydown = (e) => { if (e.key === "Enter") confirm(); };
  };
}

function shortAgent(ua = "") {
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} auf ${os}` : b;
}

// ---------------------------------------------------------------- Claude / MCP
async function claude(ctx, root) {
  const { S, api, esc, icon, toast, relTime, copyText, confirmBox } = ctx;
  const tokens = await api("/me/tokens");
  const base = (S.me.base_url || location.origin).replace(/\/+$/, "");
  const url = base + "/mcp";
  const name = (S.me.company || "KnowYourDoc").replace(/"/g, "");
  root.innerHTML = `
    <p class="lead" style="margin-top:0">Mit dem eingebauten MCP-Server kann Claude deine Wissensdatenbank durchsuchen, Einträge lesen und auf Wunsch neue anlegen. Claude sieht dabei genau das, was du mit deinem Konto auch siehst. Der Datenschutz-Check läuft auch hier: Einträge mit Kundendaten werden nicht gespeichert.</p>
    <div class="two">
      <div>
        <div class="sec-h"><h2>1. Token erstellen</h2></div>
        ${card(`<div class="frow" style="grid-template-columns:minmax(0,1fr) auto">${field("Name", `<input class="inp" id="tName" placeholder="z. B. Claude Desktop" value="Claude">`)}
          <div class="field"><label>Rechte</label><select class="inp" id="tWrite"><option value="0">Nur lesen</option>${S.me.role !== "reader" ? `<option value="1">Lesen und anlegen</option>` : ""}</select></div></div>
          <div class="row-actions" style="margin-top:12px"><button class="btn p" id="tCreate">${icon("plus")} Token erstellen</button></div>
          <div id="tNew"></div>`)}
        <div class="sec-h"><h2>Deine Tokens</h2></div>
        ${card(tokens.length ? `<div class="slist">${tokens.map((t) => `<div style="display:flex;align-items:center;gap:10px"><span style="flex:1"><b>${esc(t.name)}</b> <span class="chip mono">${esc(t.prefix)}…</span> <span class="chip">${t.can_write ? "lesen + anlegen" : "nur lesen"}</span>
          <small>erstellt ${relTime(t.created_at)} · ${t.last_used ? "zuletzt benutzt " + relTime(t.last_used) : "noch nie benutzt"}</small></span><button class="btn sm danger" data-del="${t.id}">Widerrufen</button></div>`).join("")}</div>`
          : `<div class="empty" style="padding:18px">Noch keine Tokens.</div>`)}
      </div>
      <div>
        <div class="sec-h"><h2>2. In Claude eintragen</h2></div>
        ${card(`<div class="guide">
          <h4>claude.ai und Claude Desktop</h4>
          <ol>
            <li>In Claude <b>Einstellungen → Connectors → Benutzerdefinierten Connector hinzufügen</b> öffnen.</li>
            <li>Name: <code>${esc(name)}</code></li>
            <li>URL: <code class="copy" data-copy="${esc(url)}">${esc(url)}</code></li>
            <li>Bei der Authentifizierung <b>Request-Header</b> wählen: Header <code>Authorization</code>, Wert <code>Bearer &lt;dein Token&gt;</code>.</li>
            <li>Speichern und im Chat fragen, z. B. „Was steht in unserer Wissensdatenbank zum Drucker-Spooler?“</li>
          </ol>
          <h4>Claude Code (Terminal)</h4>
          <pre><code id="ccCmd">claude mcp add --transport http ${esc(name.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "kb")} ${esc(url)} --header "Authorization: Bearer &lt;dein Token&gt;"</code><button class="cp" type="button" data-copyfrom="ccCmd">kopieren</button></pre>
          <h4>Andere MCP-Clients</h4>
          <p>Transport <b>Streamable HTTP</b>, URL wie oben, Header <code>Authorization: Bearer &lt;Token&gt;</code>.</p>
          <p class="hint">Damit Claude.ai den Server erreicht, muss die Wissensdatenbank über HTTPS aus dem Internet erreichbar sein. Für Claude Code und Claude Desktop reicht das interne Netz.</p>
        </div>`)}
      </div>
    </div>`;
  const $ = (s) => root.querySelector(s);
  root.querySelectorAll("[data-copy]").forEach((el) => (el.onclick = () => { copyText(el.dataset.copy); toast("Kopiert"); }));
  root.querySelectorAll("[data-copyfrom]").forEach((b) => (b.onclick = () => { copyText(document.getElementById(b.dataset.copyfrom).innerText); b.textContent = "kopiert ✓"; }));
  root.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox("Token widerrufen?", "Claude-Verbindungen mit diesem Token funktionieren danach nicht mehr.", "Widerrufen", true))) return;
    await api("/me/tokens/" + b.dataset.del, { method: "DELETE" }); toast("Widerrufen"); claude(ctx, root);
  }));
  $("#tCreate").onclick = async () => {
    try {
      const r = await api("/me/tokens", { method: "POST", body: { name: $("#tName").value, can_write: $("#tWrite").value === "1" } });
      $("#tNew").innerHTML = `<div class="banner" style="margin-top:14px;border-color:rgba(61,220,107,.5);background:rgba(61,220,107,.07)">${icon("key")}<span><b>Dein neuer Token. Er wird nur jetzt angezeigt.</b><br><code class="secret" style="word-break:break-all">${esc(r.token)}</code></span><button class="btn sm" id="tCopy">Kopieren</button></div>`;
      $("#tCopy").onclick = () => { copyText(r.token); toast("Token kopiert"); };
      const cmd = $("#ccCmd"); cmd.textContent = cmd.textContent.replace("<dein Token>", r.token);
    } catch (e) { toast(e.message, true); }
  };
}

// ---------------------------------------------------------------- Backup (admin)
async function backup(ctx, root) {
  const { api, icon, toast, loadTree } = ctx;
  root.innerHTML = `<div class="two"><div>
    <div class="sec-h"><h2>Export</h2></div>
    ${card(`<p style="margin-top:0;color:var(--mut)">Der Export enthält alle Themen, Einträge und Bilder als eine JSON-Datei. Du kannst ihn in jeder KnowYourDoc-Installation wieder importieren.</p>
      <a class="btn p" href="/api/export">${icon("download")} Export herunterladen</a>`)}
    <div class="sec-h"><h2>Import</h2></div>
    ${card(`<p style="margin-top:0;color:var(--mut)">Fügt Themen und Einträge aus einem Export hinzu. Bestehendes wird nicht überschrieben, gleichnamige Themen werden zusammengeführt.</p>
      <label class="btn">${icon("upload")} Export-Datei wählen<input type="file" id="imp" accept=".json" hidden></label>`)}
  </div><div>
    <div class="sec-h"><h2>Komplettes Backup</h2></div>
    ${card(`<p style="margin-top:0;color:var(--mut)">Für ein vollständiges Backup inklusive Benutzern und Audit-Log sicherst du die PostgreSQL-Datenbank. Beispiele:</p>
      <pre><code>docker compose exec db pg_dump -U knowyourdoc knowyourdoc > backup.sql</code></pre>
      <pre><code>pg_dump -h localhost -U knowyourdoc knowyourdoc > backup.sql</code></pre>
      <p style="color:var(--mut)">Bei Plesk: Datenbanken → Sichern. Die Datei <code>data/config.json</code> enthält die Verbindungsdaten und sollte mitgesichert werden.</p>`)}
  </div></div>`;
  root.querySelector("#imp").onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    try { const data = JSON.parse(await f.text()); const r = await api("/import", { method: "POST", body: data }); toast(`${r.imported} Einträge importiert`); await loadTree(); }
    catch (e) { toast("Import fehlgeschlagen: " + e.message, true); }
  };
}

// ---------------------------------------------------------------- General (admin)
async function general(ctx, root) {
  const { api, esc, toast, S, icon } = ctx;
  const s = await api("/admin/settings");
  const upd = await api("/admin/update").catch(() => null);
  root.innerHTML = `<div class="two"><div>
    <div class="sec-h"><h2>Firma</h2></div>
    ${card(`${field("Firmen- oder Teamname", `<input class="inp" id="gCompany" value="${esc(s.company_name)}" maxlength="80">`)}
      ${field("Adresse (URL)", `<input class="inp" id="gUrl" value="${esc(s.base_url)}" placeholder="https://kb.example.com">`, "Für Einladungslinks und die Claude-Anbindung.")}
      ${field("Sprache", `<select class="inp" id="gLang"><option value="de" ${s.language === "de" ? "selected" : ""}>Deutsch</option><option value="en" ${s.language === "en" ? "selected" : ""}>English (bald verfügbar)</option></select>`)}`)}
    <div class="sec-h"><h2>Datenschutz-Check</h2></div>
    ${card(field("Eigene Domains (nicht als Kundendaten melden)", `<textarea class="inp" id="gDomains" placeholder="meine-firma.ch&#10;intranet.meine-firma.ch">${esc((s.allowed_domains || []).join("\n"))}</textarea>`, "Eine pro Zeile. E-Mail-Adressen und Links mit diesen Domains gelten als unbedenklich."))}
  </div><div>
    <div class="sec-h"><h2>Claude (MCP)</h2></div>
    ${card(field("Hinweise für Claude", `<textarea class="inp" id="gMcp" maxlength="2000">${esc(s.mcp_instructions)}</textarea>`, "Claude bekommt diesen Text beim Verbinden, z. B. Sprache oder Regeln für neue Einträge."))}
    <div class="sec-h"><h2>Updates</h2></div>
    ${card(`<label class="check"><input type="checkbox" id="gUpd" ${s.update_check ? "checked" : ""}><span><b>Nach neuen Versionen suchen</b><small>Fragt höchstens zweimal am Tag bei GitHub nach der neuesten Version. Es werden keine Daten über deine Installation gesendet.</small></span></label>
      ${upd ? `<p style="color:var(--mut);margin-bottom:0">Installiert: <b>v${esc(upd.current)}</b>${upd.update_available ? ` · <a href="${esc(upd.url)}" target="_blank" rel="noopener noreferrer" style="color:var(--red2)">${icon("alert")} Neue Version v${esc(upd.latest)} verfügbar</a>` : upd.latest ? " · aktuell ✓" : ""}</p>` : ""}`)}
  </div></div>
  <div class="savebar"><span class="st"></span><button class="btn p" id="gSave">Speichern</button></div>`;
  const $ = (q) => root.querySelector(q);
  $("#gSave").onclick = async () => {
    try {
      const r = await api("/admin/settings", { method: "PUT", body: {
        company_name: $("#gCompany").value, base_url: $("#gUrl").value, language: $("#gLang").value,
        allowed_domains: $("#gDomains").value, mcp_instructions: $("#gMcp").value, update_check: $("#gUpd").checked,
      } });
      S.me.company = r.company_name; S.me.base_url = r.base_url;
      document.querySelector("#brandName").textContent = r.company_name;
      toast("Gespeichert");
    } catch (e) { toast(e.message, true); }
  };
}

// ---------------------------------------------------------------- Security policy (admin)
async function security(ctx, root) {
  const { api, toast } = ctx;
  const s = await api("/admin/settings");
  root.innerHTML = `<div class="two"><div>
    <div class="sec-h"><h2>Anmeldung</h2></div>
    ${card(`<label class="check"><input type="checkbox" id="sMfa" ${s.require_2fa ? "checked" : ""}><span><b>MFA für alle Konten vorschreiben</b><small>Wer noch keine Zwei-Faktor-Anmeldung hat, muss sie beim nächsten Aufruf einrichten, bevor er weiterarbeiten kann.</small></span></label>
      ${field("Sitzungsdauer in Stunden", `<input class="inp" id="sHours" type="number" min="1" max="720" value="${s.session_hours}" style="max-width:140px">`, "Danach ist eine neue Anmeldung nötig.")}`)}
  </div><div>
    <div class="sec-h"><h2>Immer aktiv</h2></div>
    ${card(`<ul class="plain">
      <li>Passwörter mit scrypt gehasht, mindestens 12 Zeichen</li>
      <li>Konto-Sperre für 15 Minuten nach 5 falschen Versuchen, Begrenzung der Anmeldeversuche pro IP</li>
      <li>MFA per TOTP mit 10 einmaligen Backup-Codes</li>
      <li>Sichere Cookies (HttpOnly, SameSite), CSRF-Schutz, strenge Content-Security-Policy</li>
      <li>Keine externen Aufrufe: Schriften und Bibliotheken liegen auf diesem Server</li>
      <li>API-Tokens und Backup-Codes nur als Hash gespeichert</li>
      <li>Bilder nur für angemeldete Benutzer, SVG wird abgelehnt</li>
      <li>Audit-Log für Anmeldungen, Änderungen, Exporte und Einstellungen</li></ul>`)}
  </div></div>
  <div class="savebar"><span class="st"></span><button class="btn p" id="sSave">Speichern</button></div>`;
  root.querySelector("#sSave").onclick = async () => {
    try { await api("/admin/settings", { method: "PUT", body: { require_2fa: root.querySelector("#sMfa").checked, session_hours: +root.querySelector("#sHours").value } }); toast("Gespeichert"); }
    catch (e) { toast(e.message, true); }
  };
}

// ---------------------------------------------------------------- Users (admin)
async function users(ctx, root) {
  const { api, esc, icon, toast, relTime, modal, confirmBox, copyText, S } = ctx;
  const list = await api("/admin/users");
  const linkBox = (title, link, text) => modal(`<h3>${title}</h3><p>${text}</p><div class="linkbox"><code>${esc(link)}</code></div>
    <div class="row-actions"><button class="btn" id="lCopy">Link kopieren</button><button class="btn p" data-close>Fertig</button></div>`, (m) => {
    m.querySelector("#lCopy").onclick = () => { copyText(link); toast("Link kopiert"); };
  });
  root.innerHTML = `
    <div class="sec-h"><h2>Benutzer einladen</h2></div>
    ${card(`<div class="frow" style="grid-template-columns:minmax(0,2fr) minmax(0,2fr) minmax(0,1fr) auto;align-items:end">
      ${field("E-Mail", `<input class="inp" id="uMail" type="email" placeholder="name@firma.ch">`)}
      ${field("Name", `<input class="inp" id="uName">`)}
      ${field("Rolle", `<select class="inp" id="uRole"><option value="editor">Editor</option><option value="reader">Leser</option><option value="admin">Admin</option></select>`)}
      <button class="btn p" id="uAdd" style="height:42px">${icon("plus")} Einladen</button></div>
      <p class="hint" style="margin-bottom:0">Du bekommst einen Einladungslink (7 Tage gültig), den du der Person schickst. <b>Admin</b>: alles. <b>Editor</b>: Einträge und Themen bearbeiten. <b>Leser</b>: nur lesen.</p>`)}
    <div class="sec-h"><h2>${list.length} Benutzer</h2></div>
    <div class="elist">${list.map((u) => `<div class="erow" style="grid-template-columns:minmax(0,1fr) auto auto">
      <span><span class="et">${esc(u.name || u.email)}${u.id === S.me.id ? " (du)" : ""}</span><span class="ep">${esc(u.email)} · ${u.invited ? "Einladung offen" : u.last_login ? "zuletzt " + relTime(u.last_login) : "noch nie angemeldet"}</span></span>
      <span class="etags">${u.totp_enabled ? `<span class="okpill">MFA</span>` : `<span class="chip">ohne MFA</span>`}${!u.active ? `<span class="warnpill">deaktiviert</span>` : ""}${u.locked ? `<span class="warnpill">gesperrt</span>` : ""}</span>
      <span class="row-actions" style="margin:0"><select class="inp" data-role="${u.id}" style="height:34px;width:auto">${["admin", "editor", "reader"].map((r) => `<option value="${r}" ${u.role === r ? "selected" : ""}>${roleName(r)}</option>`).join("")}</select>
        <button class="btn sm" data-more="${u.id}">…</button></span></div>`).join("")}</div>`;
  const $ = (q) => root.querySelector(q);
  $("#uAdd").onclick = async () => {
    try {
      const r = await api("/admin/users", { method: "POST", body: { email: $("#uMail").value, name: $("#uName").value, role: $("#uRole").value } });
      linkBox("Einladung erstellt", r.link, "Schick diesen Link an die Person. Damit legt sie ihr Passwort fest.");
      users(ctx, root);
    } catch (e) { toast(e.message, true); }
  };
  root.querySelectorAll("[data-role]").forEach((sel) => (sel.onchange = async () => {
    try { await api("/admin/users/" + sel.dataset.role, { method: "PUT", body: { role: sel.value } }); toast("Rolle geändert"); }
    catch (e) { toast(e.message, true); users(ctx, root); }
  }));
  root.querySelectorAll("[data-more]").forEach((b) => (b.onclick = () => {
    const u = list.find((x) => x.id === +b.dataset.more);
    modal(`<h3>${esc(u.name || u.email)}</h3><p>${esc(u.email)}</p><div class="menu-list">
      <button class="btn" id="mReset">Neuen Passwort-Link erstellen</button>
      ${u.totp_enabled ? `<button class="btn" id="mReset2">Passwort-Link + MFA zurücksetzen (Handy verloren)</button>` : ""}
      ${u.locked ? `<button class="btn" id="mUnlock">Sperre aufheben</button>` : ""}
      <button class="btn" id="mActive">${u.active ? "Deaktivieren" : "Wieder aktivieren"}</button>
      ${u.id !== S.me.id ? `<button class="btn danger" id="mDelete">Benutzer löschen</button>` : ""}</div>`, (m, close) => {
      const act = async (fn) => { try { await fn(); } catch (e) { toast(e.message, true); } close(); users(ctx, root); };
      const reset = (r2) => act(async () => { const r = await api(`/admin/users/${u.id}/reset`, { method: "POST", body: { reset_2fa: r2 } }); linkBox("Neuer Link", r.link, "Das alte Passwort und alle Sitzungen und Tokens dieser Person sind jetzt ungültig."); });
      m.querySelector("#mReset").onclick = () => reset(false);
      m.querySelector("#mReset2") && (m.querySelector("#mReset2").onclick = () => reset(true));
      m.querySelector("#mUnlock") && (m.querySelector("#mUnlock").onclick = () => act(() => api(`/admin/users/${u.id}`, { method: "PUT", body: { unlock: true } })));
      m.querySelector("#mActive").onclick = () => act(() => api(`/admin/users/${u.id}`, { method: "PUT", body: { active: !u.active } }));
      m.querySelector("#mDelete") && (m.querySelector("#mDelete").onclick = async () => {
        close();
        if (!(await confirmBox("Benutzer löschen?", `Das Konto von ${esc(u.email)} wird mit Sitzungen, Tokens und Backup-Codes gelöscht. Einträge bleiben erhalten.`, "Löschen", true))) return;
        act(() => api(`/admin/users/${u.id}`, { method: "DELETE" }));
      });
    });
  }));
}

// ---------------------------------------------------------------- Audit log (admin)
const ACTIONS = {
  login: "Anmeldung", login_failed: "Anmeldung fehlgeschlagen", login_backup_code: "Anmeldung mit Backup-Code", "2fa_failed": "MFA-Code falsch",
  logout: "Abmeldung", account_locked: "Konto gesperrt", password_changed: "Passwort geändert", password_set_via_link: "Passwort per Link gesetzt",
  "2fa_enabled": "MFA eingeschaltet", "2fa_disabled": "MFA ausgeschaltet", backup_codes_regenerated: "Neue Backup-Codes", sessions_revoked: "Sitzungen abgemeldet",
  token_created: "Token erstellt", token_revoked: "Token widerrufen", user_invited: "Benutzer eingeladen", user_changed: "Benutzer geändert",
  user_reset: "Benutzer zurückgesetzt", user_deleted: "Benutzer gelöscht", settings_changed: "Einstellungen geändert", setup_completed: "Einrichtung abgeschlossen",
  entry_created: "Eintrag erstellt", entry_changed: "Eintrag geändert", entry_deleted: "Eintrag gelöscht", topic_created: "Thema erstellt",
  topic_changed: "Thema geändert", topic_deleted: "Thema gelöscht", export: "Export", import: "Import", watchlist_changed: "Kundenliste geändert",
  image_uploaded: "Bild hochgeladen", personal_data_exported: "Eigene Daten exportiert", admin_reset_cli: "Admin per Kommandozeile zurückgesetzt",
};
async function audit(ctx, root) {
  const { api, esc } = ctx;
  let rows = await api("/admin/audit");
  const draw = () => {
    root.innerHTML = `<p class="lead" style="margin-top:0">Wer hat wann was gemacht. Inhalte von Einträgen werden hier nicht gespeichert.</p>
      <div class="tablewrap"><table class="audit"><thead><tr><th>Zeit</th><th>Benutzer</th><th>Aktion</th><th>Ziel</th><th>IP</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="${/failed|locked/.test(r.action) ? "bad" : ""}"><td class="mono">${new Date(r.at).toLocaleString("de-CH")}</td><td>${esc(r.user_email || "–")}</td>
        <td>${esc(ACTIONS[r.action] || r.action)}${r.detail?.title ? ` <small>„${esc(r.detail.title)}“</small>` : ""}</td><td class="mono">${r.target?.startsWith("entry:") ? `<a href="#/e/${r.target.slice(6)}">${esc(r.target)}</a>` : esc(r.target || "")}</td><td class="mono">${esc(r.ip || "")}</td></tr>`).join("")}
      </tbody></table></div>
      ${rows.length && rows.length % 200 === 0 ? `<div class="row-actions" style="margin-top:12px"><button class="btn" id="more">Ältere laden</button></div>` : ""}`;
    const more = root.querySelector("#more");
    if (more) more.onclick = async () => { rows = rows.concat(await api("/admin/audit?before=" + rows[rows.length - 1].id)); draw(); };
  };
  draw();
}
