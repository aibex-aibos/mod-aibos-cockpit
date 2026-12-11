# STATUS — mod-aibos-cockpit 0.2.0

Umsetzungsplan: Konzept-Repo MMC-Cockpit, Memo 48, freigegeben in Memo 49.

| # | Schritt | Stand | Ergebnis |
|---|---|---|---|
| 1 | Probe H11 | ☑ | `$.command.run` für `/btw` abgelehnt; Seiten-Chat als Eintrag mit `$.prompt.fill` (Memo 50) |
| 2 | Version | ☑ | `0.2.0`, `requires.aibos: ">=0.8,<1.0"`; Beschreibung mit Toolkit und Kommando; `validate` ohne Fehler |
| 3 | Workspaces aus JSON | ☑ | `workspaces.ts`: `aibos --workspaces --json` mit `path`, `name`, `version`, `kind`, `state`; `parseVaults` und Prüfung auf `workspace.yaml` entfallen; Tests mit Art `netz`, `missing`, `unbound`, leerer Liste, Fehlerfällen |
| 4 | Hubs aus JSON, Sammeln | ☑ | `findHubs`: `aibos --hubs --json` mit `cwd` der Session, Hubs in der Blaupause (`blueprint-2`); `hubsOf` entfällt, `aibex-aios` nur noch als Quelle eines Pakets; kein Aufruf von `aibos` am Zugende (Test); 41 Tests grün, `validate` ohne Fehler; `tsc` auf dem Rechner nicht vorhanden |
| 5 | Leiste | ☑ | 🧩 Toolkit, ▶️ Kommando mit Seiten-Chat, Reihenfolge und Startzustand nach Spec 02; Zeichen der Art, `missing`/`unbound` gedimmt, Karten (F69, F70), Hinweis F71, verdeckter Hub; 45 Tests grün, `validate` ohne Fehler und ohne Typfehler; angesehen mit iHux (Memo 52) |
| 6 | Befehl `/cockpit` | ☑ | Zeile Toolkit, Hubs mit Herkunft und „verdeckt“, Workspaces mit Art und Stand außer ok (F72), keine Zeile Kommando (F76); 46 Tests grün, `validate` ohne Fehler; headless im Projekt MMC-Cockpit mit `--plugin-dir`: Text wie Spec 02, `num_turns` 0, Kosten 0 |
| 7 | README und Prüfung | ☑ | README für 0.2 (sieben Abschnitte, AIBOS ab v0.8); `anja-pruefen` gegen Spec 06 v0.8 und Spec 02: Befund B80 (Sammeln las aufgeklappte Ordner unter einem fehlenden Workspace) behoben, sonst ohne Befund; 47 Tests grün, `validate` ohne Fehler (Memo 53) |
| 8 | Release-Kandidat | ☑ | `version: 0.2.0-rc1` im Manifest, `plugin.json` `0.2.0`; Tag `v0.2.0-rc1` annotiert mit Verweis auf Memo 48 |
| 9 | Menüs der Workspaces | ☑ | Nachtrag Memo 54 (F86–F89): ⋯ an der Titelzeile mit „Workspace hinzufügen“, ⋯ an jeder Wurzel mit „Session starten“ (nicht bei `missing`), „Info“, „Aus der Liste nehmen“; Aufträge nur ins Eingabefeld; Karte Info mit Pfad, Art und Cloud-Dienst, Version, GitHub-Ort aus `.git/config`; Sammeln mit Suche nach einem Bash-Aufruf von `aibos --workspaces add/remove/--scan/--prune`; README nachgeführt; 55 Tests grün, `validate` ohne Fehler |
| 10 | Release-Kandidat `v0.2.0-rc2` | ☑ | `version: 0.2.0-rc2` im Manifest, `plugin.json` `0.2.0`; Tag `v0.2.0-rc2` annotiert mit Verweis auf Memos 48 und 54 |
| 11 | Befunde B82, B83 | ☑ | Abnahme auf `v0.2.0-rc2` (Memos 57, 58), Entscheidung Memo 59: Karte Info so breit wie der Abschnitt, Zeilen umbrechend und nicht gedimmt (B82); Aufträge mit Ablauf `--plan`, nach Ja `--yes` (B83); 55 Tests grün, `validate` ohne Fehler |
| 12 | Release-Kandidat `v0.2.0-rc3` | ☑ | `version: 0.2.0-rc3` im Manifest, `plugin.json` `0.2.0`; Tag `v0.2.0-rc3` annotiert mit Verweis auf Memos 48, 54, 59 |
| 13 | Startzustand der Leiste | ☑ | Auftrag nach `v0.2.0-rc3` (Memo 60): beim Öffnen nur Projekt aufgeklappt, Atom `sections-6`; 55 Tests grün, `validate` bestanden |
| 14 | Release-Kandidat `v0.2.0-rc4` | ☑ | `version: 0.2.0-rc4` im Manifest, `plugin.json` `0.2.0`; Tag `v0.2.0-rc4` annotiert mit Verweis auf Memos 48, 54, 59, 60 |
| 15 | Dialoge und Info-Karte | ☑ | Abnahme `v0.2.0-rc4` (Memo 61), Probe und Bericht Memo 62: Hinzufügen und Wegnehmen mit Dialog von macOS und `aibos --workspaces add\|remove --yes`; Info-Karte im Fluss unter der Zeile (B82); 56 Tests grün, `validate` bestanden |
| 16 | Release-Kandidat `v0.2.0-rc5` | ☑ | `version: 0.2.0-rc5` im Manifest, `plugin.json` `0.2.0`; Tag `v0.2.0-rc5` annotiert mit Verweis auf Memos 48, 54, 59–62 |
