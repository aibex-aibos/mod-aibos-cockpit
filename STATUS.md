# STATUS — mod-aibos-cockpit 0.1.0

Implementierungsplan: MMC-Cockpit, Memo 16, freigegeben in Memo 17.

| # | Schritt | Stand | Ergebnis |
|---|---|---|---|
| 1 | Paket-Repo anlegen | ☑ | Manifest 0.1.0, Lizenz, Gerüst `mod/`; `claude plugin validate` bestanden; `aibos --fetch --plan` mit Wegwerf-Tag im Klon |
| 2 | Lesen der Daten (Kette, Hubs, Bausteine, Einstellungen) | ☑ | `mod/hooks/data.ts` mit kleinem YAML-Leser; 8 Tests in `data.test.tsx` bestanden, auch ungültiges YAML (F5); `claude plugin validate` ohne Typfehler; Gegenlauf mit den echten Dateien von §AIBOS: Kette 2, 17 Pakete, 9,7 ms |
| 3 | Suche nach Workspaces | ☑ | `mod/hooks/workspaces.ts`: Ausgabe von `aibos --vaults` lesen, ohne `missing`, nur mit `workspace.yaml` (F12); 5 Tests in `workspaces.test.tsx` bestanden (13 insgesamt); Gegenlauf mit dem echten `aibos`: §AIBOS, 198 ms; headless Lauf in Claude Code folgt mit Schritt 7 |
| 4 | Blaupause und Sammeln | ☑ | Blaupause `aibos-cockpit.blueprint` (Tag `blueprint-1`) mit Vertrag in `types/index.d.ts`; Sammeln nach `session.start` über `$.clock.after`, mit Suche; bei `turn.complete` der Hauptschleife ohne Suche; `refresh` für ↻ und `/cockpit`; 3 Tests in `register.test.tsx` (16 insgesamt); `validate`: `$.fs` und `$.process` nur im Sammeln. Test zum Zeichnen folgt mit Schritt 5 |
| 5 | Leiste | ☑ | Pane „AIBOS Cockpit“ mit ↻ und Zustand, vier Abschnitten in der Reihenfolge F7 (Workspaces zu); Titelzeile grau, Titel mit Zahl links, Pfeil rechts; Inhalte eingerückt; Bausteine nach Art gruppiert, Details beim Überfahren; Hubs als Link; Hinweise (F5); 5 Tests der Leiste (21 insgesamt), auch Zeichnen ohne `$.fs`/`$.process` (F30); in der Desktop-App angesehen und von iHux angenommen (Memo 21) |
| 6 | Baum | ☑ | `mod/hooks/tree.ts`: eine Ebene je Aufklappen über `$.fs.list`, ohne `.`-Namen und `@Secret`, Ordner vor Dateien; Projekt (`@/`), Paket-Repo (in `@Package`), Schublade (`@…`), Git-Repo (`.git`, nur Vorhandensein) mit Symbolen; offene Ebenen am Zugende neu gelesen; Klick auf eine Datei zeigt sie nur lesend im Pane `aibos-cockpit-file`; ⋯ mit „Session starten“ (Eingabefeld); Symbole vor den Abschnittstiteln; 5 Tests in `tree.test.tsx`, 6 neue im Pane (32 insgesamt); in der Desktop-App angesehen (Memo 22). Nachtrag: Hover über Boxen mit `position: absolute`, ⋯ öffnet ein schwebendes Menü über bzw. unter der Zeile, Klick daneben schließt es; 3 weitere Tests (35 insgesamt) (Memo 23). Nachtrag Leiste (Memo 25): Reihenfolge Bausteine, Einstellungen, Hubs, Workspaces, Projekt; Titelpfeile ⏵/⏷; Gruppen der Bausteine und Einstellungen klappbar, mit Symbolen; Detail der Bausteine als schwebende Karte; Abschnitt Projekt mit dem Baum des Projekts der Session; 39 Tests |
| 7 | Befehl `/cockpit` | ☐ | |
| 8 | Prüfung (`anja-pruefen`) | ☐ | |
| 9 | Release-Kandidat `v0.1.0-rc1` | ☐ | |
