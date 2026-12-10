# STATUS — mod-aibos-cockpit 0.2.0

Umsetzungsplan: Konzept-Repo MMC-Cockpit, Memo 48, freigegeben in Memo 49.

| # | Schritt | Stand | Ergebnis |
|---|---|---|---|
| 1 | Probe H11 | ☑ | `$.command.run` für `/btw` abgelehnt; Seiten-Chat als Eintrag mit `$.prompt.fill` (Memo 50) |
| 2 | Version | ☑ | `0.2.0`, `requires.aibos: ">=0.8,<1.0"`; Beschreibung mit Toolkit und Kommando; `validate` ohne Fehler |
| 3 | Workspaces aus JSON | ☑ | `workspaces.ts`: `aibos --workspaces --json` mit `path`, `name`, `version`, `kind`, `state`; `parseVaults` und Prüfung auf `workspace.yaml` entfallen; Tests mit Art `netz`, `missing`, `unbound`, leerer Liste, Fehlerfällen |
| 4 | Hubs aus JSON, Sammeln | ☑ | `findHubs`: `aibos --hubs --json` mit `cwd` der Session, Hubs in der Blaupause (`blueprint-2`); `hubsOf` entfällt, `aibex-aios` nur noch als Quelle eines Pakets; kein Aufruf von `aibos` am Zugende (Test); 41 Tests grün, `validate` ohne Fehler; `tsc` auf dem Rechner nicht vorhanden |
| 5 | Leiste | ☐ | |
| 6 | Befehl `/cockpit` | ☐ | |
| 7 | README und Prüfung | ☐ | |
| 8 | Release-Kandidat | ☐ | |
