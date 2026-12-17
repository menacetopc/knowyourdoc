// Datenschutz-Check: erkennt Kundendaten anhand von Mustern.
// Läuft live im Editor (Browser) und zusätzlich beim Speichern auf dem Server.

const ALLOW_DOMAINS = [
  "microsoft.com", "office.com", "office365.com", "microsoftonline.com", "azure.com", "windows.net", "live.com",
  "outlook.com", "github.com", "cloudflare.com", "apple.com", "google.com", "example.com", "example.org", "example.net",
  "contoso.com", "fabrikam.com", "learn.microsoft.com", "jamf.com", "ui.com", "unifi.ui.com",
  "veeam.com", "fortinet.com", "sophos.com", "intune.microsoft.com", "localhost", "w3.org", "mozilla.org",
  "wikipedia.org", "stackoverflow.com", "youtube.com", "admin.microsoft.com", "entra.microsoft.com", "security.microsoft.com",
];
// Zusätzliche erlaubte Domains (z. B. die eigene Firmendomain), in den Einstellungen gepflegt.
let EXTRA_DOMAINS = [];
export function setExtraAllowedDomains(list) {
  EXTRA_DOMAINS = (Array.isArray(list) ? list : []).map((d) => String(d).toLowerCase());
}
const allowedDomain = (d) => {
  d = d.toLowerCase();
  return [...ALLOW_DOMAINS, ...EXTRA_DOMAINS].some((a) => d === a || d.endsWith("." + a));
};
const PLACEHOLDER_RE = /^<[^>]+>$|^kunde [a-z]$|^x+$/i;

function isPrivateV4(ip) {
  const p = ip.split(".").map(Number);
  return p[0] === 10 || p[0] === 127 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
    (p[0] === 169 && p[1] === 254) || p[0] === 0;
}
function luhn(num) {
  const d = num.replace(/\D/g, "");
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = +d[i];
    if (alt) { n *= 2; if (n > 9) n -= 9; }
    sum += n; alt = !alt;
  }
  return sum % 10 === 0;
}

// severity: hoch | mittel | info
// Microsoft 365 hosts whose sub-domain names a customer tenant
const MS_TENANT_HOSTS = ["onmicrosoft.com", "sharepoint.com", "mail.protection.outlook.com"];
const reEscape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const RULES = [
  { id: "secret", label: "Passwort", severity: "hoch",
    re: /\b(passwor[dt]|kennwort|pw|pwd|pass|passphrase|psk|wlan-?key|pin)\s*[:=]\s*([^\s`'"<]{3,})/gi,
    group: 2, replace: "<PASSWORT>" },
  { id: "token", label: "Token / API-Key", severity: "hoch",
    re: /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})\b/g,
    replace: "<TOKEN>" },
  { id: "email", label: "E-Mail-Adresse", severity: "hoch",
    re: /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    test: (m) => !allowedDomain(m[1]) && !/^(user|benutzer|admin|name|vorname\.nachname|max\.muster)@/i.test(m[0]),
    replace: "<EMAIL>" },
  { id: "tenant", label: "Tenant-Domain", severity: "hoch",
    // Scans free text for "<name>.<microsoft host>" (not a URL allow-list check)
    re: new RegExp(String.raw`\b([A-Za-z0-9-]+)\.(` + MS_TENANT_HOSTS.map(reEscape).join("|") + String.raw`)\b`, "gi"),
    test: (m) => !/^(contoso|fabrikam|firma|tenant|kunde)$/i.test(m[1]),
    replace: "<TENANT>.$2" },
  { id: "iban", label: "IBAN", severity: "hoch",
    re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g, replace: "<IBAN>" },
  { id: "ahv", label: "AHV-Nummer", severity: "hoch", re: /\b756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}\b/g, replace: "<AHV>" },
  { id: "card", label: "Kreditkarte", severity: "hoch", re: /\b(?:\d[ -]?){13,19}\b/g, test: (m) => luhn(m[0]), replace: "<KARTE>" },
  { id: "phone", label: "Telefonnummer", severity: "hoch",
    re: /(?:\+|00)\d{2}[\s./-]?\(?0?\)?\d{2}[\s./-]?\d{3}[\s./-]?\d{2}[\s./-]?\d{2}\b|\b0\d{2}[\s./-]\d{3}[\s./-]\d{2}[\s./-]\d{2}\b/g,
    replace: "<TELEFON>" },
  { id: "company", label: "Firmenname", severity: "hoch",
    re: /\b([A-ZÄÖÜ][\wÄÖÜäöü&.'-]+(?:\s+[A-ZÄÖÜ&][\wÄÖÜäöü&.'-]+){0,3})\s+(AG|GmbH|SA|Sàrl|SARL|KLG|KG|Ltd\.?|Inc\.?|LLC|Genossenschaft)\b/g,
    test: (m) => !/^(Firma|Die|Der|Bei|Kunde)$/i.test(m[1]) && !/^(Microsoft|Apple|Google|Cloudflare|Veeam|Sophos|Fortinet|Ubiquiti|Jamf|Dell|HP|Lenovo|Kunde\s+[A-Z])$/i.test(m[1]),
    replace: "Kunde A" },
  { id: "person", label: "Personenname", severity: "mittel",
    re: /\b(Herr|Frau|Hr\.|Fr\.)\s+([A-ZÄÖÜ][a-zäöüé]+(?:\s+[A-ZÄÖÜ][a-zäöüé]+)?)/g, replace: "$1 X" },
  { id: "ipv4pub", label: "Öffentliche IP", severity: "hoch",
    re: /\b((?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3})\b/g,
    test: (m) => !isPrivateV4(m[1]) && !/^(1\.1\.1\.1|8\.8\.8\.8|8\.8\.4\.4|9\.9\.9\.9|1\.0\.0\.1|255\.255\.255\.\d+)$/.test(m[1]),
    replace: "<PUBLIC-IP>" },
  { id: "ipv4priv", label: "Interne IP", severity: "info",
    re: /\b((?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3})\b/g,
    test: (m) => isPrivateV4(m[1]) && !/^(127\.0\.0\.1|0\.0\.0\.0)$/.test(m[1]) && !/\.x$/.test(m[1]),
    replace: (m) => m[1].replace(/\.\d+$/, ".x") },
  { id: "mac", label: "MAC-Adresse", severity: "mittel", re: /\b(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b/g, replace: "<MAC>" },
  { id: "ipv6", label: "IPv6-Adresse", severity: "mittel",
    re: /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, replace: "<IPv6>" },
  { id: "guid", label: "GUID (Tenant-/Objekt-ID)", severity: "mittel",
    re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    test: (m) => !/^0{8}-/.test(m[0]), replace: "<GUID>" },
  { id: "domain", label: "Kunden-Domain / Hostname", severity: "mittel",
    re: /\b((?:[a-z0-9-]+\.)+(?:ch|li|de|at|com|net|org|swiss|local|lan|intern|corp|ad|eu|io))\b/gi,
    test: (m, text) => {
      const d = m[1].toLowerCase();
      if (allowedDomain(d)) return false;
      const before = text[m.index - 1];
      if (before === "@") return false; // schon als E-Mail erkannt
      if (/\.(onmicrosoft|sharepoint)\./.test(d)) return false;
      return true;
    },
    replace: (m) => (/\.(local|lan|intern|corp|ad)$/i.test(m[1]) ? "firma.local" : "firma.ch") },
  { id: "unc", label: "UNC-Pfad", severity: "mittel", re: /\\\\[A-Za-z0-9._-]+\\[^\s`]*[^\s`.,;:)]/g, replace: "\\\\SRV-FILE01\\Share" },
  { id: "address", label: "Adresse (PLZ Ort)", severity: "info",
    re: /\b[A-ZÄÖÜ][a-zäöüé]+(?:strasse|str\.|weg|gasse|platz|rain|halde)\s+\d+[a-z]?\b/g, replace: "<ADRESSE>" },
];

export function scanText(text) {
  const out = [];
  if (!text) return out;
  for (const r of RULES) {
    r.re.lastIndex = 0;
    let m;
    while ((m = r.re.exec(text))) {
      if (m[0].length === 0) { r.re.lastIndex++; continue; }
      const value = r.group ? m[r.group] : m[0];
      if (PLACEHOLDER_RE.test(value.trim())) continue;
      if (r.test && !r.test(m, text)) continue;
      const start = r.group ? m.index + m[0].lastIndexOf(value) : m.index;
      let repl = typeof r.replace === "function" ? r.replace(m) : r.replace.replace(/\$(\d)/g, (_, g) => m[+g] || "");
      out.push({ rule: r.id, label: r.label, severity: r.severity, value, start, end: start + value.length, replacement: repl });
    }
  }
  // Überlappungen entfernen (die erste/strengere Regel gewinnt)
  out.sort((a, b) => a.start - b.start || sevRank(a) - sevRank(b));
  const res = [];
  let lastEnd = -1;
  for (const f of out) {
    if (f.start < lastEnd) continue;
    res.push(f);
    lastEnd = f.end;
  }
  return res;
}
const sevRank = (f) => ({ hoch: 0, mittel: 1, info: 2 }[f.severity] ?? 3);

// Eigene Kundenliste: nur SHA-256-Hashes werden gespeichert, nie die Namen selbst.
export function normalizeName(s) {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
export async function sha256(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function scanWatchlist(text, hashes) {
  if (!text || !hashes || !hashes.length) return [];
  const set = new Set(hashes);
  const words = [];
  const re = /[\p{L}\p{N}][\p{L}\p{N}&'.-]*/gu;
  let m;
  while ((m = re.exec(text))) words.push({ w: m[0], start: m.index, end: m.index + m[0].length });
  const found = [];
  const seen = new Set();
  for (let n = 4; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const slice = words.slice(i, i + n);
      const phrase = normalizeName(slice.map((x) => x.w).join(" "));
      if (!phrase || phrase.length < 3) continue;
      const h = await sha256(phrase);
      if (set.has(h)) {
        const start = slice[0].start, end = slice[n - 1].end;
        if ([...seen].some(([s, e]) => start < e && end > s)) continue;
        seen.add([start, end]);
        found.push({ rule: "watch", label: "Kunde aus deiner Liste", severity: "hoch",
          value: text.slice(start, end), start, end, replacement: "Kunde A" });
      }
    }
  }
  return found;
}

export async function scanAll(text, hashes) {
  const a = scanText(text);
  const b = await scanWatchlist(text, hashes);
  const all = [...b, ...a].sort((x, y) => x.start - y.start);
  const res = [];
  let lastEnd = -1;
  for (const f of all) { if (f.start < lastEnd) continue; res.push(f); lastEnd = f.end; }
  return res;
}
