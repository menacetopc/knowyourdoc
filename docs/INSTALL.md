# Installation

KnowYourDoc ist eine Node.js-Anwendung mit PostgreSQL-Datenbank. Sie läuft überall, wo es **Node.js 22 oder neuer** und **PostgreSQL 13 oder neuer** gibt. Nach der Installation wird alles im Browser eingerichtet.

- [Docker Compose](#docker-compose)
- [Linux-Server ohne Docker](#linux-server-ohne-docker)
- [Webhosting (Plesk, cPanel)](#webhosting-plesk-cpanel)
- [Reverse Proxy und HTTPS](#reverse-proxy-und-https)
- [Erster Start: Setup-Code](#erster-start-setup-code)
- [Updates](#updates)
- [Backup und Wiederherstellung](#backup-und-wiederherstellung)
- [Notfall: Admin-Zugang verloren](#notfall-admin-zugang-verloren)
- [Konfiguration per Umgebungsvariablen](#konfiguration-per-umgebungsvariablen)

## Docker Compose

```bash
mkdir knowyourdoc && cd knowyourdoc
curl -fsSLO https://raw.githubusercontent.com/menacetopc/knowyourdoc/main/docker-compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/menacetopc/knowyourdoc/main/.env.example
sed -i "s/^DB_PASSWORD=.*/DB_PASSWORD=$(openssl rand -hex 24)/" .env
docker compose up -d
docker compose logs app
```

Das Image `ghcr.io/menacetopc/knowyourdoc` wird von GitHub Actions gebaut, auf CVEs geprüft und signiert. Es läuft als Nicht-Root-Benutzer mit schreibgeschütztem Dateisystem.

Signatur prüfen (optional):

```bash
cosign verify ghcr.io/menacetopc/knowyourdoc:latest \
  --certificate-identity-regexp 'https://github.com/menacetopc/knowyourdoc/' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
```

Standardmässig ist die App nur auf `127.0.0.1:3000` erreichbar. Zum Testen im Netzwerk `KYD_BIND=0.0.0.0` in `.env` setzen. Für den Betrieb einen [Reverse Proxy mit HTTPS](#reverse-proxy-und-https) davorschalten.

## Linux-Server ohne Docker

Für Debian 12/13 und Ubuntu 22.04/24.04. Das Skript installiert Node.js 22, PostgreSQL, einen eigenen Systembenutzer, einen abgesicherten systemd-Dienst und auf Wunsch Nginx mit Let's-Encrypt-Zertifikat.

```bash
curl -fsSLO https://github.com/menacetopc/knowyourdoc/releases/latest/download/install.sh
less install.sh     # vorher lesen
sudo bash install.sh --domain kb.example.com --email admin@example.com
```

Ohne `--domain` läuft die App nur lokal auf Port 3000. Das Skript legt die Datenbank selbst an, der Datenbankschritt im Browser entfällt.

Manuell geht es so:

```bash
git clone https://github.com/menacetopc/knowyourdoc.git /opt/knowyourdoc
cd /opt/knowyourdoc && npm ci --omit=dev
DATABASE_URL=postgres://user:passwort@localhost/knowyourdoc node server.js
```

## Webhosting (Plesk, cPanel)

Funktioniert bei jedem Hoster, der **Node.js-Anwendungen** und eine **PostgreSQL-Datenbank** anbietet. Reines PHP-Webhosting reicht nicht.

> **PostgreSQL bei Plesk:** Plesk unterstützt PostgreSQL, der Hoster muss die Komponente aber installiert haben (Tools & Einstellungen → Updates → Komponenten → PostgreSQL-Server). Gibt es nur MySQL/MariaDB, kann eine externe PostgreSQL-Datenbank (z. B. eines Cloud-Anbieters) mit SSL verwendet werden.

### Plesk

1. Die neueste `knowyourdoc-x.y.z.zip` von den [Releases](https://github.com/menacetopc/knowyourdoc/releases) herunterladen. Sie enthält alle Abhängigkeiten.
2. **Datenbanken → Datenbank hinzufügen**: Typ *PostgreSQL*, Name und Benutzer frei wählen, Passwort notieren.
3. **Dateimanager**: ZIP in ein Verzeichnis ausserhalb von `httpdocs` hochladen, z. B. `/knowyourdoc`, und entpacken.
4. **Node.js** (Erweiterung) für die Domain öffnen:
   - Node.js-Version: **22** oder neuer
   - Anwendungsstamm: `/knowyourdoc`
   - Dokumentstamm: `/knowyourdoc/public`
   - Anwendungsstartdatei: **`app.cjs`**
   - Anwendungsmodus: production
5. **Node.js aktivieren**, dann **App neu starten**.
6. Die Domain im Browser öffnen. Den Setup-Code findest du im Dateimanager unter `knowyourdoc/data/setup-code.txt`.
7. Im Assistenten die PostgreSQL-Daten aus Schritt 2 eintragen (Server meist `localhost`), dann Firma und Admin anlegen.
8. **SSL/TLS-Zertifikate** für die Domain aktivieren (Let's Encrypt) und „Dauerhafte SEO-sichere 301-Weiterleitung von HTTP zu HTTPS“ einschalten.

### cPanel

1. **PostgreSQL-Datenbanken**: Datenbank und Benutzer anlegen, Benutzer der Datenbank zuweisen.
2. ZIP mit dem **Dateimanager** hochladen und entpacken, z. B. nach `~/knowyourdoc`.
3. **Setup Node.js App → Create Application**:
   - Node.js-Version 22+, Application mode *Production*
   - Application root: `knowyourdoc`, Application URL: deine (Sub-)Domain
   - Application startup file: **`app.cjs`**
4. **Start App**, dann die URL öffnen und dem Assistenten folgen. Der Setup-Code steht in `knowyourdoc/data/setup-code.txt`.

### Andere Node.js-Hoster

Startbefehl `node server.js` (oder `app.cjs`, wenn der Hoster `require()` verwendet). Port kommt aus `PORT`. Datenbank entweder per `DATABASE_URL` oder im Web-Installer.

## Reverse Proxy und HTTPS

KnowYourDoc soll nur über HTTPS erreichbar sein. Beispiele:

- [Caddy](../deploy/Caddyfile) (holt das Zertifikat automatisch)
- [Nginx](../deploy/nginx.conf) (mit `certbot --nginx`)

Wichtig: Der Proxy muss `X-Forwarded-For` und `X-Forwarded-Proto` setzen. Steht kein Proxy davor, `TRUST_PROXY=false` setzen.

## Erster Start: Setup-Code

Solange KnowYourDoc nicht eingerichtet ist, erzeugt es einen einmaligen Setup-Code. Ohne diesen Code kann niemand die Einrichtung abschliessen, auch wenn die Seite schon aus dem Internet erreichbar ist.

| Installation | Wo steht der Code? |
|---|---|
| Docker | `docker compose logs app` |
| Linux-Dienst | `journalctl -u knowyourdoc` oder `/opt/knowyourdoc/data/setup-code.txt` |
| Plesk / cPanel | Dateimanager: `data/setup-code.txt` im Anwendungsordner |

Nach der Einrichtung wird die Datei gelöscht und `/setup` ist gesperrt.

## Updates

Datenbank-Änderungen werden beim Start automatisch eingespielt.

- **Docker**: `docker compose pull && docker compose up -d`
- **Linux-Skript**: `sudo bash install.sh` erneut ausführen (Daten bleiben erhalten)
- **Plesk/cPanel**: neue ZIP entpacken und alles ausser dem Ordner `data` ersetzen, dann App neu starten

Admins sehen unter **Einstellungen → Allgemein**, ob eine neue Version verfügbar ist (abschaltbar).

## Backup und Wiederherstellung

Alles, auch Bilder, liegt in PostgreSQL. Ein Datenbank-Backup ist ein vollständiges Backup.

```bash
# Docker
docker compose exec db pg_dump -U knowyourdoc knowyourdoc | gzip > kyd-$(date +%F).sql.gz
# Wiederherstellen in eine leere Datenbank
gunzip -c kyd-2026-01-01.sql.gz | docker compose exec -T db psql -U knowyourdoc knowyourdoc
```

Zusätzlich gibt es unter **Einstellungen → Backup** einen JSON-Export aller Themen, Einträge und Bilder, der sich in jede andere Installation importieren lässt. Bei Installationen ohne Docker auch `data/config.json` sichern (Verbindungsdaten).

## Notfall: Admin-Zugang verloren

Passwort vergessen oder Handy mit Authenticator verloren und keine Backup-Codes mehr? Ein anderer Admin kann unter **Benutzer → … → Passwort-Link + MFA zurücksetzen** helfen. Gibt es keinen anderen Admin:

```bash
docker compose exec app node server/cli.js reset-admin admin@example.com   # Docker
cd /opt/knowyourdoc && sudo -u knowyourdoc npm run reset-admin -- admin@example.com   # Linux
```

Das gibt einen Link aus, mit dem ein neues Passwort gesetzt wird. MFA muss danach neu eingerichtet werden.

## Konfiguration per Umgebungsvariablen

Alles ist optional. Ohne Datenbank-Variablen fragt der Web-Installer die Verbindung ab.

| Variable | Bedeutung | Standard |
|---|---|---|
| `DATABASE_URL` | PostgreSQL-Verbindung als URL | – |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Alternativ einzeln | – |
| `DB_SSL` | `true` für verschlüsselte DB-Verbindung | `false` |
| `DB_SSL_VERIFY` | `false`, um das DB-Zertifikat nicht zu prüfen | `true` |
| `PORT` | Port der App | `3000` |
| `HOST` | Adresse, auf der die App lauscht | `0.0.0.0` |
| `DATA_DIR` | Ordner für `config.json` und Setup-Code | `./data` |
| `TRUST_PROXY` | `X-Forwarded-*`-Header vertrauen | `true` |
