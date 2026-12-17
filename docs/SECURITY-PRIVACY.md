# Sicherheit und Datenschutz

KnowYourDoc ist für interne IT-Dokumentation gebaut, also für Wissen, das nicht in fremde Hände gehört. Diese Seite beschreibt, was die Software dafür tut und was du als Betreiber beitragen musst.

## Konten und Anmeldung

| Massnahme | Umsetzung |
|---|---|
| Passwörter | scrypt (N=2^17, r=8, p=1, OWASP-Empfehlung), mindestens 12 Zeichen, nie im Klartext gespeichert |
| Zwei-Faktor (MFA) | TOTP nach RFC 6238 mit jeder Authenticator-App, QR-Code oder manueller Schlüssel |
| Backup-Codes | 10 Codes pro Konto, jeder genau einmal gültig, nur als SHA-256 gespeichert, jederzeit neu erzeugbar |
| MFA-Pflicht | Admins können MFA für alle Konten vorschreiben; ohne MFA kommt man nur noch auf die Einrichtungsseite |
| Brute-Force-Schutz | Sperre für 15 Minuten nach 5 Fehlversuchen pro Konto, zusätzlich Begrenzung pro IP und pro E-Mail |
| Sitzungen | Zufälliges 256-Bit-Token im Cookie (`HttpOnly`, `SameSite=Lax`, `Secure` bei HTTPS), in der Datenbank nur als Hash. Dauer einstellbar, „alle anderen Geräte abmelden“ |
| Passwortwechsel | Meldet alle anderen Sitzungen ab |
| Rollen | Admin, Editor, Leser. Die Prüfung passiert auf dem Server, nicht nur in der Oberfläche |
| Einladungen | Einmal-Link, 7 Tage gültig, Token nur im URL-Fragment (landet nicht in Server-Logs) |
| Erstinstallation | Einmaliger Setup-Code aus dem Server-Log, danach ist `/setup` gesperrt |

## Web-Sicherheit

- **Content Security Policy**: Skripte, Schriften, Bilder und Verbindungen nur vom eigenen Server, keine Einbettung in fremde Seiten (`frame-ancestors 'none'`)
- **CSRF-Schutz**: Jede schreibende Anfrage braucht einen eigenen Header, den fremde Seiten nicht setzen können, und eine passende `Origin`
- Weitere Header: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, HSTS bei HTTPS
- **Markdown** wird vor der Anzeige mit DOMPurify bereinigt
- **SQL** ausschliesslich mit Platzhaltern (parametrisiert)
- **Bilder**: nur PNG, JPEG, GIF, WebP, erkannt am Dateiinhalt, max. 10 MB. SVG wird abgelehnt, weil es Skripte enthalten kann. Bilder sind nur für angemeldete Benutzer abrufbar
- **Grössenlimits** für alle Anfragen
- **API-Tokens** (für Claude/MCP) nur als SHA-256 gespeichert, einzeln widerrufbar, wahlweise nur lesend, nie mehr Rechte als der Benutzer

## Datenschutz (DSG / DSGVO)

- **Keine externen Aufrufe**: Schriften, Editor, Bibliotheken liegen auf deinem Server. Kein CDN, keine Analyse, keine Telemetrie. Externe Bilder in Einträgen werden durch die CSP blockiert, damit beim Lesen nichts nach aussen geht.
- Einzige Ausnahme: der **Update-Check** fragt bei GitHub nach der neuesten Version. Er sendet keine Daten über deine Installation und lässt sich unter Einstellungen → Allgemein abschalten.
- **Datenschutz-Check** beim Schreiben, beim Import und bei Einträgen von Claude: erkennt Kundendaten, bevor sie gespeichert werden. Die eigene Kundenliste wird nur als SHA-256-Fingerabdruck gespeichert.
- **Auskunftsrecht**: Jede Person kann unter Profil alle über sie gespeicherten Daten als JSON herunterladen.
- **Löschung**: Admins können Konten löschen. Sitzungen, Tokens und Backup-Codes werden mitgelöscht, im Audit-Log wird die E-Mail-Adresse entfernt. Einträge bleiben erhalten, aber ohne Verknüpfung zur Person.
- **Audit-Log**: Anmeldungen, fehlgeschlagene Versuche, Sperren, Änderungen an Einträgen, Benutzern und Einstellungen, Exporte. Inhalte von Einträgen werden dort nicht gespeichert.
- **Datenminimierung**: Gespeichert werden E-Mail, Name, Rolle, Login-Zeitpunkte, IP und Browser der aktiven Sitzungen. Nicht mehr.

## Lieferkette und bekannte Sicherheitslücken (CVEs)

Keine Software ist dauerhaft frei von Sicherheitslücken. KnowYourDoc ist darauf ausgelegt, sie schnell zu finden und zu schliessen:

- **Wenige Abhängigkeiten**: auf dem Server nur `hono`, `@hono/node-server` und `pg`. Kryptografie mit dem in Node.js eingebauten Modul
- **Dependabot** prüft wöchentlich npm-Pakete, das Docker-Basisimage und die GitHub Actions
- **npm audit** in jedem Build, der Build schlägt bei hohen oder kritischen Lücken fehl
- **CodeQL** (statische Code-Analyse) bei jedem Push und wöchentlich
- **Grype** (Anchore) scannt jedes Container-Image, der Build schlägt bei behebbaren kritischen oder hohen CVEs fehl
- **Wöchentlicher Neubau** des Images, damit Sicherheitsupdates des Basisimages ankommen
- **SBOM** (Software-Stückliste) und **signierte Images** (cosign) auf GHCR
- Lücken melden: siehe [SECURITY.md](../SECURITY.md)

## Was du als Betreiber tun solltest

- [ ] Nur über **HTTPS** betreiben (Reverse Proxy, siehe [INSTALL.md](INSTALL.md#reverse-proxy-und-https))
- [ ] Unter Einstellungen → Sicherheit **MFA für alle vorschreiben**
- [ ] **Updates** zeitnah einspielen
- [ ] Die Datenbank **regelmässig sichern** und die Wiederherstellung testen
- [ ] Die Datenbank nicht öffentlich erreichbar machen
- [ ] Eigene Firmendomains unter Einstellungen → Allgemein eintragen, damit der Datenschutz-Check sie nicht meldet
