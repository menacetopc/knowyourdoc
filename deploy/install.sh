#!/usr/bin/env bash
# KnowYourDoc installer for Debian 12/13 and Ubuntu 22.04/24.04 (without Docker).
#
# Installs Node.js 22, PostgreSQL, a dedicated system user, a hardened systemd service
# and optionally Nginx with a Let's Encrypt certificate.
#
#   curl -fsSLO https://github.com/menacetopc/knowyourdoc/releases/latest/download/install.sh
#   less install.sh                       # read it first
#   sudo bash install.sh --domain kb.example.com --email admin@example.com
#
# Options:
#   --domain NAME    public host name; sets up Nginx + HTTPS (Let's Encrypt)
#   --email ADDR     e-mail for Let's Encrypt notifications (with --domain)
#   --version X.Y.Z  install a specific release instead of the latest
#   --port N         local port of the app (default 3000)
set -euo pipefail

REPO="menacetopc/knowyourdoc"
APP_DIR="/opt/knowyourdoc"
APP_USER="knowyourdoc"
DOMAIN="" ; LE_EMAIL="" ; VERSION="latest" ; PORT=3000

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --email) LE_EMAIL="$2"; shift 2 ;;
    --version) VERSION="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    *) echo "Unbekannte Option: $1"; exit 1 ;;
  esac
done

say() { printf '\n\033[1;31m▸\033[0m %s\n' "$*"; }
[[ $EUID -eq 0 ]] || { echo "Bitte mit sudo ausführen."; exit 1; }
. /etc/os-release
[[ "$ID" == "debian" || "$ID" == "ubuntu" || "${ID_LIKE:-}" == *debian* ]] || { echo "Nur Debian und Ubuntu werden unterstützt."; exit 1; }

say "Pakete installieren"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg unzip postgresql >/dev/null

if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]]; then
  say "Node.js 22 installieren (NodeSource)"
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -qq && apt-get install -y -qq nodejs >/dev/null
fi

say "Benutzer und Verzeichnis anlegen"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$APP_DIR" "$APP_DIR/data"

say "KnowYourDoc herunterladen ($VERSION)"
TMP="$(mktemp -d)"
if [[ "$VERSION" == "latest" ]]; then URL="https://github.com/$REPO/releases/latest/download"; NAME="$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | grep -oP '"name":\s*"\Kknowyourdoc-[0-9.]+\.zip' | head -1)";
else URL="https://github.com/$REPO/releases/download/v$VERSION"; NAME="knowyourdoc-$VERSION.zip"; fi
curl -fsSL -o "$TMP/$NAME" "$URL/$NAME"
curl -fsSL -o "$TMP/$NAME.sha256" "$URL/$NAME.sha256"
(cd "$TMP" && sha256sum -c "$NAME.sha256")
unzip -q "$TMP/$NAME" -d "$TMP"
# Keep data/ (config, setup code) on updates, replace everything else
find "$APP_DIR" -mindepth 1 -maxdepth 1 ! -name data -exec rm -rf {} +
cp -r "$TMP/knowyourdoc/." "$APP_DIR/"
chown -R root:"$APP_USER" "$APP_DIR" && chown -R "$APP_USER":"$APP_USER" "$APP_DIR/data"
chmod -R o-rwx "$APP_DIR"
rm -rf "$TMP"

if [[ ! -f "$APP_DIR/data/config.json" ]]; then
  say "PostgreSQL-Datenbank anlegen"
  DB_PW="$(openssl rand -base64 33 | tr -d '/+=' | cut -c1-40)"
  sudo -u postgres psql -qtc "SELECT 1 FROM pg_roles WHERE rolname='knowyourdoc'" | grep -q 1 \
    && sudo -u postgres psql -qc "ALTER ROLE knowyourdoc WITH LOGIN PASSWORD '$DB_PW'" \
    || sudo -u postgres psql -qc "CREATE ROLE knowyourdoc WITH LOGIN PASSWORD '$DB_PW'"
  sudo -u postgres psql -qtc "SELECT 1 FROM pg_database WHERE datname='knowyourdoc'" | grep -q 1 \
    || sudo -u postgres createdb -O knowyourdoc knowyourdoc
  umask 077
  cat > "$APP_DIR/data/config.json" <<EOF
{ "database": { "host": "127.0.0.1", "port": 5432, "database": "knowyourdoc", "user": "knowyourdoc", "password": "$DB_PW" } }
EOF
  chown "$APP_USER":"$APP_USER" "$APP_DIR/data/config.json"
fi

say "systemd-Dienst einrichten"
cat > /etc/systemd/system/knowyourdoc.service <<EOF
[Unit]
Description=KnowYourDoc knowledge base
After=network.target postgresql.service
Wants=postgresql.service

[Service]
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$APP_DIR
Environment=NODE_ENV=production PORT=$PORT HOST=127.0.0.1 DATA_DIR=$APP_DIR/data
ExecStart=/usr/bin/node $APP_DIR/server.js
Restart=on-failure
# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$APP_DIR/data
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictNamespaces=true
LockPersonality=true
CapabilityBoundingSet=
AmbientCapabilities=
SystemCallArchitectures=native

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now knowyourdoc
systemctl restart knowyourdoc

if [[ -n "$DOMAIN" ]]; then
  say "Nginx und HTTPS für $DOMAIN"
  apt-get install -y -qq nginx certbot python3-certbot-nginx >/dev/null
  sed -e "s/kb.example.com/$DOMAIN/g" -e "s/127.0.0.1:3000/127.0.0.1:$PORT/" "$APP_DIR/deploy/nginx.conf" > /etc/nginx/sites-available/knowyourdoc
  ln -sf /etc/nginx/sites-available/knowyourdoc /etc/nginx/sites-enabled/knowyourdoc
  nginx -t && systemctl reload nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos ${LE_EMAIL:+-m "$LE_EMAIL"} ${LE_EMAIL:---register-unsafely-without-email} --redirect
fi

sleep 3
say "Fertig"
if [[ -f "$APP_DIR/data/setup-code.txt" ]]; then
  echo "  Setup-Code: $(cat "$APP_DIR/data/setup-code.txt")"
fi
echo "  Öffne ${DOMAIN:+https://$DOMAIN}${DOMAIN:-http://<server>:$PORT (nur lokal erreichbar, Reverse Proxy nötig)} und folge dem Einrichtungsassistenten."
echo "  Logs: journalctl -u knowyourdoc -f"
