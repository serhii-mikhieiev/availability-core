# Terminfinder

[![CI](https://github.com/serhii-mikhieiev/availability-core/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/serhii-mikhieiev/availability-core/actions/workflows/ci.yml)

`availability-core` · TypeScript · [English](./README.md)

**Was passiert, wenn jemand den vorgeschlagenen Termin inzwischen belegt hat?** Terminfinder prüft die Verfügbarkeit unmittelbar vor der Bestätigung erneut.

## Vollständiges Projekt und öffentlicher Auszug

Das vollständige Praxisprojekt führt Mitarbeiter-/Gruppenauswahl, Suchkriterien, Vorschlag, erneute Prüfung und lokale Terminanlage zusammen. Die Web-App und importierbare n8n-Workflows verwenden dieselbe Suchlogik; ein ERP-Adapter ist vorbereitet. Dieser öffentliche Auszug demonstriert den deterministischen Kern mit synthetischen Kalendern und Snapshot-Tests.

## Ein gemeinsamer Termin

Synthetisches Beispiel für den 2. Oktober 2026 in der Zeitzone Europe/Berlin. Gesucht ist ein Zeitfenster von 60 Minuten ab 08:00 Uhr.

![Kalender A ist von 08 bis 10 Uhr belegt, B von 09 bis 11 Uhr. 11 bis 12 Uhr ist für beide frei.](./assets/de.png)

| Kalender | Belegt |
| --- | --- |
| A | 08:00–10:00 |
| B | 09:00–11:00 |

**Erster Vorschlag · 11:00–12:00 Uhr**

Die Belegung von B endet um 11:00 Uhr. Da die Endzeit selbst frei ist, kann der neue Termin genau dann beginnen.

## Schnellstart

Node.js 22.18.0 oder 24.18.0 mit nativer TypeScript-Unterstützung. Die festgelegten Entwicklungsabhängigkeiten werden einmal installiert. Die Demo hat keine Laufzeitabhängigkeiten.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run demo
```

Erwartete Ausgabe: `11:00–12:00 → unavailable`. Die Tests prüfen [Kernlogik](./tests/core.test.ts) und [Kalenderstände](./tests/snapshot.test.ts).

## Vom Kalender zur Entscheidung

1. **Intervalle zusammenführen.** Überlappende Belegungen ergeben einen gemeinsamen Block von 08:00 bis 11:00 Uhr.
2. **Zeitfenster finden.** Die Suche berücksichtigt die gewünschte Dauer und die Arbeitszeiten.
3. **Erneut prüfen.** Belegt B inzwischen 11:15–11:30 Uhr, ist der Vorschlag nicht mehr verfügbar.

## Was die Tests unterscheiden

[Öffentlicher TypeScript-Kern · 28/28 Tests · Stand 0fd7333](https://github.com/serhii-mikhieiev/availability-core/actions/runs/50499291862)

- Ende um 11:00 Uhr, neuer Beginn um 11:00 Uhr — kein Konflikt.
- Eine neue Belegung innerhalb des Vorschlags — Konflikt.
- Unbekannte Person — Fehler. Ein fehlender Kalender bedeutet keine freie Zeit.

## Umfang

Das Beispiel erläutert die Terminlogik mit synthetischen Daten. Die erneute Prüfung reserviert keinen Termin. Eine Anbindung an einen produktiven Kalender ist nicht Teil dieses Beispiels.

## Technische Details

[Architektur](./docs/architecture.md) · [Herkunft](./docs/provenance.md) · [Sicherheit](./SECURITY.md). Lizenz und Weitergaberecht müssen vom Eigentümer bestätigt werden.

## Portfolio

[Projektübersicht](https://serhii-mikhieiev.github.io/?lang=de&project=terminfinder) · [GitHub-Profil](https://github.com/serhii-mikhieiev) · [Lebenslauf](https://serhii-mikhieiev.github.io/lebenslauf.html?lang=de) · [Portfolio als PDF (DE)](https://serhii-mikhieiev.github.io/docs/portfolio-de.pdf)
