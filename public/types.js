// Eintragstypen: jeder Typ hat Farbe, Icon, Felder und eine Vorlage.
export const TYPES = {
  Learning: { icon: "bulb", color: "#e3342a", hint: "Gelöster Fall: Problem, Ursache, Lösung",
    fields: [["kunde", "Kunde (anonym)", "z. B. Kunde A (KMU, ~40 MA)"], ["zeitaufwand", "Zeitaufwand", "z. B. 2 h"]],
    body: `## Problem
Was wurde gemeldet? Fehlermeldung 1:1.

## Umgebung
- OS / Version:
- Produkt / Version:
- Besonderheiten:

## Analyse
Was wurde geprüft, und was hat es nicht gelöst?

## Ursache

## Lösung
1.

## Learning
- Was nehmen wir mit?
- Was prüfen wir beim nächsten Mal zuerst?
` },
  Anleitung: { icon: "book", color: "#bfe0ff", hint: "Schritt-für-Schritt How-to",
    fields: [["plattform", "Plattform", "z. B. Intune, Windows Server 2022"], ["dauer", "Dauer", "z. B. 15 min"]],
    body: `## Ziel
Was ist danach erreicht?

## Voraussetzungen
- Rechte:
- Lizenz:

## Schritte
1.
2.
3.

## Prüfen
Woran erkenne ich, dass es funktioniert?

## Rollback
` },
  Policy: { icon: "shield", color: "#ff9d96", hint: "Eine Policy mit Einstellungen und Erklärung",
    fields: [["lizenz", "Lizenz", "z. B. Entra ID P1"], ["status", "Status", "entwurf / getestet / produktiv getestet"], ["name", "Policy-Name", "CA0XX-Zielgruppe-App-Bedingung-Aktion"]],
    body: `## Was macht sie?
Ein bis zwei Sätze in einfachen Worten.

## Warum
Welches Risiko deckt sie ab?

## Einstellungen

| Feld | Wert |
|---|---|
| Benutzer einschliessen | |
| Benutzer ausschliessen | CA-Exclude-BreakGlass |
| Zielressourcen | |
| Bedingungen | |
| Gewähren / Sitzung | |
| Status | Erst Nur Bericht |

## Vor dem Aktivieren prüfen

## Auswirkungen für Benutzer

## Häufige Probleme
` },
  Baseline: { icon: "layers", color: "#3ddc6b", hint: "Standard-Set für jede Umgebung",
    fields: [["geltung", "Gilt für", "z. B. KMU mit Business Premium"]],
    body: `## Zweck

## Bestandteile

| Nr. | Element | Macht |
|---|---|---|
| 01 | | |

## Rollout-Reihenfolge
1.

## Ausnahmen
` },
  Checkliste: { icon: "checklist", color: "#e9b949", hint: "Abhaken bei jedem Kunden",
    fields: [],
    body: `## Vorbereitung
- [ ] 
- [ ] 

## Durchführung
- [ ] 

## Abschluss
- [ ] Doku aktualisiert
` },
  Projekt: { icon: "flow", color: "#b48cff", hint: "Projekt mit Retro: Umzug, Migration, Rollout",
    fields: [["kunde", "Kunde (anonym)", ""], ["zeitraum", "Zeitraum", "z. B. 05.–06.10.2026"], ["team", "Team", "z. B. 2 Techniker"]],
    body: `## Ziel

## Ausgangslage

## Vorbereitung
- [ ] Inventar / Plan
- [ ] Kommunikation an Benutzer
- [ ] Rollback-Plan

## Ablauf

| Zeit | Schritt | Ergebnis |
|---|---|---|
| | | |

## Was lief gut

## Was lief schlecht

## Aufwand
Geplant vs. effektiv.

## Learnings
` },
  Notiz: { icon: "note", color: "#9aa5b1", hint: "Freier Text", fields: [], body: "" },
};
export const TYPE_NAMES = Object.keys(TYPES);
