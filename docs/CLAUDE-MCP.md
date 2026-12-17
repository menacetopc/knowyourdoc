# Claude anbinden (MCP)

KnowYourDoc hat einen eingebauten [MCP-Server](https://modelcontextprotocol.io) unter `https://<deine-adresse>/mcp`. Damit kann Claude die Wissensdatenbank durchsuchen, Einträge lesen und, mit einem Schreib-Token, neue Einträge anlegen.

Die einfachste Anleitung steht in der App selbst unter **Einstellungen → Mit Claude verbinden**: dort sind deine URL und dein Token schon eingesetzt.

## Werkzeuge

| Tool | Macht | Token |
|---|---|---|
| `kb_search` | Volltextsuche, liefert Treffer mit Ausschnitt | lesen |
| `kb_get_entry` | Einen Eintrag vollständig lesen | lesen |
| `kb_list_topics` | Themenbaum mit IDs | lesen |
| `kb_list_entries` | Einträge nach Thema, Typ oder Tag | lesen |
| `kb_create_entry` | Neuen Eintrag anlegen, mit Datenschutz-Check | lesen + anlegen |

Findet der Datenschutz-Check in einem neuen Eintrag Kundendaten, wird er **nicht** gespeichert. Claude bekommt die Funde zurück und kann den Text anonymisieren.

## Token erstellen

Einstellungen → Mit Claude verbinden → Token erstellen. Der Token beginnt mit `kyd_` und wird nur einmal angezeigt. Er hat höchstens die Rechte deines Kontos. Leser bekommen nur Lese-Tokens.

## claude.ai und Claude Desktop

1. Einstellungen → Connectors → Benutzerdefinierten Connector hinzufügen
2. URL: `https://<deine-adresse>/mcp`
3. Authentifizierung über Request-Header: `Authorization` = `Bearer kyd_…`

claude.ai verbindet sich aus dem Internet. Die Wissensdatenbank muss dafür über HTTPS öffentlich erreichbar sein. In Team- und Enterprise-Plänen trägt ein Owner den Connector ein, dann teilen sich alle Mitglieder diesen einen Token.

## Claude Code

```bash
claude mcp add --transport http knowyourdoc https://<deine-adresse>/mcp --header "Authorization: Bearer kyd_…"
```

## Andere MCP-Clients

Transport *Streamable HTTP*, Methode POST, JSON-Antworten, Header `Authorization: Bearer <Token>`.

## Hinweise für Claude anpassen

Unter Einstellungen → Allgemein → Claude (MCP) steht der Text, den Claude beim Verbinden bekommt, z. B. „Antworte auf Deutsch“ oder Regeln für neue Einträge.

## Geplant

OAuth-Anmeldung, damit in claude.ai jede Person mit ihrem eigenen Konto verbindet.
