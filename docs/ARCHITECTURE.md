# Architektur und Entwicklung

KnowYourDoc ist bewusst einfach gehalten: ein Node.js-Prozess, eine PostgreSQL-Datenbank, ein Frontend ohne Build-Schritt. So lässt es sich auf jedem Server und jedem Node.js-Webhosting betreiben und gut überblicken.

## Überblick

```
Browser ──HTTPS──► Reverse Proxy ──► node server.js (Hono) ──► PostgreSQL
                                      │
Claude ──HTTPS + Bearer-Token──► /mcp ┘
```

| Teil | Technik | Warum |
|---|---|---|
| Server | Node.js 22+, [Hono](https://hono.dev) | klein, schnell, wenige Abhängigkeiten |
| Datenbank | PostgreSQL 13+ über `pg` | robust, Volltextsuche eingebaut, ein Backup für alles |
| Frontend | Vanilla JavaScript (ES-Module), kein Build | läuft überall, leicht anpassbar |
| Editor | Toast UI Editor (vendored) | WYSIWYG + Markdown, Tabellen, Bilder |
| Krypto | `node:crypto` (scrypt, HMAC, Zufall) | keine nativen Add-ons, läuft auch bei Hostern |

## Verzeichnisse

| Pfad | Inhalt |
|---|---|
| `server.js` | Einstiegspunkt: Initialisierung, HTTP-Server, sauberes Herunterfahren |
| `app.cjs` | CommonJS-Startdatei für Plesk, cPanel, Passenger |
| `server/src/config.js` | Umgebungsvariablen und `data/config.json` (nur DB-Verbindung) |
| `server/src/db.js` | Verbindungspool, Migrationen, kleine Query-Helfer |
| `server/src/state.js` | Lebenszyklus: `install` → `waiting` → `setup` → `ready`, Setup-Code |
| `server/src/app.js` | Hono-App: Security-Header, CSRF, Authentifizierung, Routing, Seiten |
| `server/src/auth.js` | Sitzungen, API-Tokens, Rollenprüfung (`requireUser`) |
| `server/src/security.js` | Passwort-Hashing, Tokens, TOTP, Backup-Codes, Rate-Limit |
| `server/src/settings.js` | Instanz-Einstellungen aus der Tabelle `settings` |
| `server/src/content.js` | Themen, Einträge, Versionen, Suche, Import/Export |
| `server/src/mcp.js` | MCP-Server für Claude |
| `server/src/demo.js` | Tutorial und Beispielinhalte für den Setup-Assistenten |
| `server/src/audit.js` | Audit-Log |
| `server/src/routes/` | API-Routen: `account` (Login, MFA, Profil, Tokens), `admin`, `content`, `setup`, `uploads` |
| `server/migrations/` | SQL-Migrationen, werden beim Start der Reihe nach eingespielt |
| `server/cli.js` | `npm run reset-admin` für Notfälle |
| `server/test/` | API-Tests gegen eine echte PostgreSQL-Datenbank |
| `public/` | Frontend: `index.html` + `app.js` (App), `settings.js`, `login.*`, `setup.*`, `pii.js` (Datenschutz-Check, auch serverseitig genutzt) |
| `public/vendor/` | Mitgelieferte Bibliotheken und Schriften (keine CDNs) |
| `deploy/` | `install.sh`, Nginx- und Caddy-Beispiele |

## Ablauf einer Anfrage

1. **Security-Header** (CSP, HSTS …) werden an jede Antwort gehängt.
2. **Wer ruft an?** Bei `/api/*`, `/mcp`, `/uploads/*` und Seiten wird der Benutzer aus dem Bearer-Token oder dem Sitzungs-Cookie gelesen.
3. **CSRF**: Schreibende Browser-Anfragen brauchen den Header `X-KYD: 1` und eine passende `Origin`.
4. **Grössenlimit** für den Request-Body.
5. **Phase**: Solange die Einrichtung nicht fertig ist, gehen alle Seiten auf `/setup`.
6. **Route** mit `requireUser(rolle)`: prüft Anmeldung, abgeschlossene MFA, MFA-Pflicht und Rolle.

## Datenmodell

| Tabelle | Inhalt |
|---|---|
| `settings` | Schlüssel/Wert (JSONB): Firmenname, URL, MFA-Pflicht, Kundenliste-Hashes … |
| `users` | Konten, Rolle, Passwort-Hash, TOTP, Sperre, Einladung |
| `backup_codes` | 10 MFA-Backup-Codes pro Konto (Hash, benutzt am) |
| `sessions` | Sitzungen (Hash des Cookies), inkl. „MFA noch offen“ |
| `api_tokens` | Tokens für Claude/MCP (Hash), lesen oder schreiben |
| `topics` | Themenbaum, `parent_id` beliebig tief |
| `entries` | Einträge mit Markdown, Tags (JSONB), Feldern, Suchindex (`tsvector`) |
| `versions` | Frühere Stände eines Eintrags |
| `uploads` | Bilder (BYTEA) |
| `audit_log` | Wer hat wann was getan |

Der Suchindex wird per Trigger aus Titel (Gewicht A), Tags (B) und Text (C) gebaut. Die Konfiguration `simple` funktioniert sprachunabhängig und lässt Fachbegriffe wie `Get-Service` intakt.

## Lokal entwickeln

```bash
npm ci
docker run -d --name kyd-db -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17-alpine
DATABASE_URL=postgres://postgres:dev@localhost/postgres npm run dev
```

`npm run dev` startet neu, sobald sich eine Datei ändert. Frontend-Dateien in `public/` brauchen nur einen Browser-Reload.

## Tests

```bash
docker run -d --name kyd-test -e POSTGRES_PASSWORD=test -p 5433:5432 postgres:17-alpine
TEST_DATABASE_URL=postgres://postgres:test@localhost:5433/postgres npm test
```

Die Tests löschen die Testdatenbank zu Beginn. Sie decken Setup, Rechte, CSRF, MFA mit Backup-Codes, Konto-Sperre, Bilder, verschachtelte Themen, Suche, Datenschutz-Check, MCP und Export/Import ab.

## Neue Datenbank-Änderung

Neue Datei `server/migrations/002_beschreibung.sql` anlegen. Bestehende Migrationen nie ändern, sobald sie veröffentlicht sind. Beim nächsten Start wird die Datei automatisch in einer Transaktion eingespielt.

## Release

Tag `vX.Y.Z` pushen. GitHub Actions baut dann das Docker-Image (signiert, mit SBOM) und das ZIP für Webhoster und hängt `install.sh` an das Release.

## Vendor-Bibliotheken

`public/vendor/vendor.js` bündelt Toast UI Editor (mit Deutsch), DOMPurify und marked:

```bash
npm i -D esbuild @toast-ui/editor@3 dompurify marked
cat > /tmp/vendor-entry.js <<'X'
import Editor from '@toast-ui/editor';
import '@toast-ui/editor/dist/i18n/de-de';
import DOMPurify from 'dompurify';
import { marked } from 'marked';
window.KBVendor = { Editor, DOMPurify, marked };
X
npx esbuild /tmp/vendor-entry.js --bundle --minify --format=iife --outfile=public/vendor/vendor.js
```

Weitere: `three.module.min.js` (3D-Dashboard), `pdf.min.mjs` + Worker (PDF-Import), `mammoth.browser.min.js` (Word-Import), `qrcode.mjs` (MFA-QR-Code), Schriften Archivo und JetBrains Mono (SIL Open Font License).
