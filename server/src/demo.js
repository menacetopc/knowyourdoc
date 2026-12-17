// Demo content that can be loaded in the setup wizard: a topic tree for typical IT work,
// a short hands-on tutorial and a few neutral example entries. Everything can be edited or deleted afterwards.
import { insertTopic, saveEntry } from "./content.js";

/** Topic tree. `key` links entries to topics, `children` can be nested as deep as needed. */
export const DEMO_TOPICS = [
  { key: "start", name: "Erste Schritte", icon: "flag", description: "Tutorial: so funktioniert KnowYourDoc" },
  { key: "m365", name: "Microsoft 365", icon: "cloud", description: "Tenant, Identität, Mail, Zusammenarbeit", children: [
    { key: "m365/identity", name: "Entra ID & Conditional Access", icon: "key" },
    { key: "m365/exchange", name: "Exchange Online", icon: "mail" },
    { key: "m365/teams", name: "Teams, SharePoint & OneDrive", icon: "users" },
  ]},
  { key: "endpoint", name: "Endpoint & MDM", icon: "device", description: "Geräteverwaltung für Windows, macOS und Mobile", children: [
    { key: "endpoint/intune", name: "Intune", icon: "device" },
    { key: "endpoint/apple", name: "Apple-Geräte", icon: "apple" },
  ]},
  { key: "server", name: "Server & Infrastruktur", icon: "server", description: "On-Prem, Virtualisierung, Fernzugriff", children: [
    { key: "server/ad", name: "Active Directory & GPO", icon: "tree" },
    { key: "server/virt", name: "Virtualisierung", icon: "layers" },
  ]},
  { key: "netz", name: "Netzwerk & Firewalls", icon: "network", description: "LAN, WLAN, VPN und Perimeter", children: [
    { key: "netz/fw", name: "Firewalls & VPN", icon: "wall" },
    { key: "netz/dns", name: "DNS & DHCP", icon: "globe" },
  ]},
  { key: "sec", name: "Security & Incident", icon: "shield", description: "Vorfälle, Härtung, Audit", children: [
    { key: "sec/ir", name: "Incident Response", icon: "alert" },
    { key: "sec/policies", name: "Richtlinien", icon: "lock" },
  ]},
  { key: "backup", name: "Backup & Recovery", icon: "backup", description: "Sicherung, Restore, Aufbewahrung" },
  { key: "clients", name: "Clients & Hardware", icon: "laptop", description: "Arbeitsplätze, Drucker, Peripherie", children: [
    { key: "clients/windows", name: "Windows", icon: "laptop", children: [
      { key: "clients/windows/drucker", name: "Drucker & Scanner", icon: "printer" },
    ]},
  ]},
  { key: "ablauf", name: "Projekte & Abläufe", icon: "flow", description: "Onboarding, Umzüge, Migrationen" },
];

const TUTORIAL = `Willkommen! Diese Checkliste führt dich in rund zehn Minuten durch alles Wichtige. Hake jeden Punkt direkt hier ab, die Häkchen werden gespeichert.

## 1. Dein Konto absichern
- [ ] Oben rechts auf das Zahnrad und dann **Profil & Sicherheit** öffnen
- [ ] **MFA einrichten**: QR-Code mit einer Authenticator-App scannen (z. B. Microsoft Authenticator, Aegis, 2FAS)
- [ ] Die **10 Backup-Codes** ausdrucken oder im Passwort-Manager speichern. Jeder Code funktioniert genau einmal, falls das Handy weg ist.

## 2. Den ersten Eintrag schreiben
- [ ] Oben rechts auf **+ Neu** klicken und den Typ **Learning** wählen
- [ ] Einen Titel eingeben und die Vorlage ausfüllen
- [ ] Ein **Bild einfügen**: Screenshot machen und mit Ctrl+V direkt in den Editor einfügen, oder per Drag & Drop
- [ ] Einen **Code-Block** einfügen (Toolbar oder drei Backticks). In der Ansicht hat jeder Code-Block oben rechts einen Knopf zum Kopieren.
- [ ] Mit **Ctrl+S** speichern

## 3. Den Datenschutz-Check ausprobieren
- [ ] Im Editor eine erfundene E-Mail-Adresse oder eine öffentliche IP-Adresse eintippen
- [ ] Rechts erscheint sofort eine Warnung. Mit **→ Platzhalter** wird der Fund ersetzt.
- [ ] Unter **Einstellungen → Datenschutz** die Namen deiner Kunden eintragen. Gespeichert werden nur Fingerabdrücke, nie die Namen selbst.

## 4. Ordnung schaffen
- [ ] In der Seitenleiste bei **Themen** auf **+** klicken und eine eigene Kategorie anlegen
- [ ] In einer Kategorie **Unterthema** wählen. Unterthemen lassen sich beliebig tief verschachteln.
- [ ] Einen wichtigen Eintrag mit der Stecknadel **anpinnen**, damit er auf dem Dashboard erscheint

## 5. Finden statt suchen
- [ ] **Ctrl+K** oder **/** drücken und ein Stichwort eingeben
- [ ] Auf einen **Tag** klicken, um alle Einträge mit diesem Tag zu sehen

## 6. Im Team arbeiten (nur Admins)
- [ ] Unter **Einstellungen → Benutzer** Kolleginnen und Kollegen einladen und eine Rolle wählen (Admin, Editor, Leser)
- [ ] Unter **Einstellungen → Sicherheit** MFA für alle vorschreiben

## 7. Claude anbinden (optional)
- [ ] Unter **Einstellungen → Mit Claude verbinden** einen persönlichen Token erstellen
- [ ] Der Anleitung dort folgen. Danach kann Claude deine Wissensdatenbank durchsuchen und auf Wunsch neue Einträge anlegen.

## 8. Backup nicht vergessen
- [ ] Unter **Einstellungen → Backup** einen Export herunterladen
- [ ] Zusätzlich die PostgreSQL-Datenbank regelmässig sichern (siehe Dokumentation)

Fertig? Dann kannst du diese Kategorie **Erste Schritte** löschen oder als Vorlage für eigene Einführungen behalten.
`;

const EDITOR_GUIDE = `Der Editor arbeitet wahlweise **WYSIWYG** (wie Word) oder in **Markdown**. Unten rechts im Editor kannst du umschalten.

## Formatieren
| Was | So geht's |
|---|---|
| Überschrift | Toolbar **H** oder \`## Titel\` |
| Fett / kursiv | Ctrl+B / Ctrl+I |
| Checkliste | Toolbar oder \`- [ ] Punkt\` |
| Tabelle | Toolbar Tabellen-Symbol |
| Link | Ctrl+K im Editor oder Toolbar |

## Bilder
- **Einfügen aus der Zwischenablage**: Screenshot (Windows: Win+Shift+S, macOS: Cmd+Ctrl+Shift+4) und dann Ctrl+V
- **Drag & Drop**: Bilddatei in den Editor ziehen
- **Toolbar**: Bild-Symbol, dann Datei wählen

Erlaubt sind PNG, JPEG, GIF und WebP bis 10 MB. Bilder sind nur für angemeldete Benutzer sichtbar.

## Code
Code-Blöcke bekommen in der Ansicht automatisch einen **Kopieren**-Knopf:

\`\`\`powershell
Get-Service -Name Spooler | Restart-Service -Verbose
\`\`\`

\`\`\`bash
sudo systemctl status knowyourdoc
\`\`\`

Kurzer Code im Fliesstext geht mit einfachen Backticks: \`ipconfig /flushdns\`.
`;

/** Neutral example entries. No real names, addresses or customer data. */
export const DEMO_ENTRIES = [
  { topic: "start", type: "Checkliste", pinned: true, title: "Tutorial: In 10 Minuten startklar", tags: ["tutorial", "erste-schritte"], body: TUTORIAL },
  { topic: "start", type: "Anleitung", title: "So funktioniert der Editor (Bilder, Code, Tabellen)", tags: ["tutorial", "editor"], body: EDITOR_GUIDE },
  { topic: "clients/windows/drucker", type: "Learning", title: "Beispiel: Druckaufträge bleiben in der Warteschlange hängen", tags: ["drucker", "spooler", "windows", "beispiel"],
    meta: { kunde: "Kunde A (KMU, ~20 MA)", zeitaufwand: "30 min" },
    body: `## Problem
Druckaufträge bleiben mit Status „Wird gedruckt“ stehen, nichts kommt aus dem Drucker. Neue Aufträge stauen sich dahinter.

## Umgebung
- OS / Version: Windows 11 23H2
- Drucker: Netzwerkdrucker über Druckserver

## Analyse
- Drucker per Webinterface erreichbar, Testseite direkt am Gerät funktioniert
- Neustart des Clients hilft nur kurz

## Ursache
Ein defekter Auftrag blockiert den Druckerwarteschlangen-Dienst (Spooler).

## Lösung
1. Dienst stoppen, Warteschlange leeren, Dienst starten:

\`\`\`powershell
Stop-Service -Name Spooler -Force
Remove-Item "$env:SystemRoot\\System32\\spool\\PRINTERS\\*" -Force
Start-Service -Name Spooler
\`\`\`

2. Testseite drucken

## Learnings
- Wenn es auf mehreren Clients gleichzeitig auftritt, zuerst den Spooler auf dem **Druckserver** prüfen.
` },
  { topic: "ablauf", type: "Checkliste", title: "Vorlage: Neue Mitarbeiterin oder neuen Mitarbeiter einrichten", tags: ["onboarding", "vorlage"],
    body: `Kopiere diesen Eintrag mit **Duplizieren** für jede neue Person.

## Vor dem ersten Tag
- [ ] Benutzerkonto anlegen, Lizenz zuweisen
- [ ] Gruppen und Verteiler nach Abteilung
- [ ] Gerät vorbereiten und registrieren
- [ ] MFA-Einrichtung vorbereiten (Temporary Access Pass oder Termin)

## Am ersten Tag
- [ ] Anmeldung und MFA zusammen einrichten
- [ ] Drucker, Laufwerke, Teams-Kanäle prüfen
- [ ] Kurze Einführung: Passwort-Manager, Phishing melden, Support-Kontakt

## Nach einer Woche
- [ ] Nachfragen, ob alles funktioniert
- [ ] Offene Berechtigungen nachtragen
` },
  { topic: "sec/policies", type: "Policy", title: "Vorlage: Passwort- und MFA-Richtlinie", tags: ["richtlinie", "mfa", "passwort", "vorlage"],
    meta: { lizenz: "keine besondere", status: "Entwurf" },
    body: `> **Was regelt sie?**
>
> Wie Konten geschützt werden. Angelehnt an aktuelle Empfehlungen: lange Passphrasen statt komplizierter Regeln, MFA überall.

## Regeln
| Bereich | Vorgabe |
|---|---|
| Passwortlänge | mindestens 12 Zeichen, Passphrasen empfohlen |
| Ablauf | kein erzwungener Wechsel, nur bei Verdacht |
| MFA | Pflicht für alle Konten, für Admins phishingresistent (FIDO2) |
| Notfallkonten | zwei Konten, ohne MFA-Pflicht, Passwort im Tresor, Anmeldung wird überwacht |
| Passwort-Manager | Pflicht für gemeinsam genutzte Zugänge |

## Ausnahmen
Nur befristet, dokumentiert und von der IT-Leitung freigegeben.
` },
  { topic: "backup", type: "Baseline", title: "Beispiel: Backup-Grundregeln (3-2-1-1-0)", tags: ["backup", "baseline", "beispiel"],
    body: `## Die Regel
| Zahl | Bedeutung |
|---|---|
| 3 | Kopien der Daten (Original + 2 Backups) |
| 2 | verschiedene Speichermedien |
| 1 | Kopie ausser Haus oder in der Cloud |
| 1 | Kopie offline oder unveränderbar (immutable) |
| 0 | Fehler bei der Wiederherstellungsprüfung |

## Mindestens prüfen
- [ ] Werden alle Server, Datenbanken und Cloud-Daten (z. B. M365) gesichert?
- [ ] Wie lange werden Sicherungen aufbewahrt?
- [ ] Wann war der letzte erfolgreiche **Restore-Test**?
` },
];

/** Inserts the demo topics and entries inside an open transaction. */
export async function loadDemo(client, userId) {
  const ids = {};
  const walk = async (list, parentId) => {
    let sort = 0;
    for (const t of list) {
      const row = await insertTopic(client, { parent_id: parentId, name: t.name, icon: t.icon, description: t.description || "", sort: sort++ });
      ids[t.key] = row.id;
      if (t.children) await walk(t.children, row.id);
    }
  };
  await walk(DEMO_TOPICS, null);
  for (const e of DEMO_ENTRIES) {
    await saveEntry(null, { ...e, topic_id: ids[e.topic] }, userId, { noVersion: true, client });
  }
}

/** A minimal start when no demo content is wanted: one empty category so the editor has a place to save to. */
export async function loadEmpty(client) {
  await insertTopic(client, { name: "Allgemein", icon: "folder", description: "Hier landen neue Einträge, bis du eigene Kategorien anlegst", sort: 0 });
}
