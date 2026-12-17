# KnowYourDoc

[![Powered by Claude](https://img.shields.io/badge/Powered%20by-Claude-D97757)](https://claude.ai)

**Die selbst gehostete IT-Wissensdatenbank mit eingebautem Datenschutz-Check.**
Anleitungen, Learnings, Policies, Baselines und Checklisten an einem Ort, durchsuchbar, sicher und auf Wunsch direkt mit Claude verbunden.

> 🇬🇧 *Self-hosted IT knowledge base with a live privacy check, MFA, unlimited categories, image paste, and a built-in MCP server for Claude. Runs on Docker, any Linux server or Node.js web hosting (Plesk, cPanel). The interface is German for now, English is planned.*

## Funktionen

- **Themenbaum ohne Grenzen**: Kategorien und Unterthemen beliebig tief verschachteln, mit Icon und Beschreibung
- **Eintragstypen mit Vorlagen**: Learning, Anleitung, Policy, Baseline, Checkliste, Projekt, Notiz
- **Ausgebauter Editor** (WYSIWYG oder Markdown): Tabellen, Checklisten, Code-Blöcke, **Bilder per Ctrl+V, Drag & Drop oder Upload**
- **Code mit Kopier-Knopf**: jeder Code-Block hat in der Ansicht einen „kopieren“-Knopf und zeigt seine Sprache
- **Datenschutz-Check live beim Schreiben**: E-Mails, Telefonnummern, Passwörter, Tokens, IPs, GUIDs, Firmennamen, IBAN/AHV und eine eigene Kundenliste (nur als Fingerabdruck gespeichert)
- **Volltextsuche** mit Ctrl+K, Tags, Anpinnen, Versionen, Duplizieren, Markdown-Export
- **Import** aus Word, PDF, HTML, Markdown oder per Kopieren & Einfügen aus Hudu, IT Glue, Confluence …
- **Benutzer und Rollen**: Admin, Editor, Leser, Einladung per Link
- **Sicherheit**: MFA mit Authenticator-App und **10 Backup-Codes**, Login-Sperre, Audit-Log, strenge Security-Header
- **Claude-Anbindung (MCP)**: persönliche Tokens, Anleitung mit der eigenen URL direkt in der App
- **Setup-Assistent im Browser** wie bei Hudu: Firmenname, URL, Admin-Konto, optional Tutorial und Beispielinhalte
- **Alles im Web-GUI**: keine Konfigurationsdateien nach der Installation

## Installation

| Weg | Für wen | Anleitung |
|---|---|---|
| **Docker Compose** | VPS, NAS, Server mit Docker | [unten](#docker-compose) |
| **Installationsskript** | Debian / Ubuntu ohne Docker | [docs/INSTALL.md](docs/INSTALL.md#linux-server-ohne-docker) |
| **Webhosting** | Plesk, cPanel oder andere Node.js-Hoster | [docs/INSTALL.md](docs/INSTALL.md#webhosting-plesk-cpanel) |

Voraussetzungen: **Node.js 22+** und **PostgreSQL 13+** (bei Docker ist beides dabei).

### Docker Compose

```bash
mkdir knowyourdoc && cd knowyourdoc
curl -fsSLO https://raw.githubusercontent.com/menacetopc/knowyourdoc/main/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/menacetopc/knowyourdoc/main/.env.example
sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$(openssl rand -hex 24)/" .env
docker compose up -d
docker compose logs app | grep -A2 Setup-Code
```

Dann `http://localhost:3000` öffnen, den Setup-Code eingeben und den Assistenten durchlaufen. Für den Betrieb gehört ein Reverse Proxy mit HTTPS davor, Beispiele für [Caddy](deploy/Caddyfile) und [Nginx](deploy/nginx.conf) liegen bei.

## Mit Claude verbinden

In KnowYourDoc unter **Einstellungen → Mit Claude verbinden** einen Token erstellen und der Anleitung dort folgen. Details: [docs/CLAUDE-MCP.md](docs/CLAUDE-MCP.md).

## Dokumentation

- [Installation, Updates, Backup](docs/INSTALL.md)
- [Sicherheit und Datenschutz](docs/SECURITY-PRIVACY.md)
- [Claude / MCP](docs/CLAUDE-MCP.md)
- [Architektur und Entwicklung](docs/ARCHITECTURE.md)
- [Sicherheitslücke melden](SECURITY.md)

## Lizenz

[GNU AGPL-3.0](LICENSE). Du darfst KnowYourDoc frei nutzen, anpassen und selbst betreiben. Wer eine veränderte Version als Dienst für andere anbietet, muss den geänderten Quellcode ebenfalls veröffentlichen.

---

*Powered by [Claude](https://claude.ai).*
