# mod-aibos-cockpit

Eine Mod für Claude Code als Paket von AIbex AIBOS. Sie zeigt in der Desktop-App eine Seitenleiste **AIBOS Cockpit** mit sieben klappbaren Abschnitten:

- 🧩 **Toolkit:** der Assistent der Session und die geholten Pakete, nach Art gruppiert.
- ⚙️ **Einstellungen:** die `.aibos/config.yaml` der Kette, nur zur Anzeige.
- 🌐 **Hubs:** die wirksame Hub-Liste von AIBOS (`aibos --hubs --json`); Herkunft und URL beim Überfahren, ein verdeckter Hub gedimmt.
- 📊 **Monitor:** Tokens und Kosten des letzten Zugs und der Session, dazu der Kontext.
- ▶️ **Kommando:** „Seiten-Chat“ trägt `/btw ` ins Eingabefeld ein; die Frage tippst und schickst du selbst ab.
- 🏵️ **Workspaces:** die Workspace-Liste von AIBOS (`aibos --workspaces --json`) als Bäume, bei Bedarf aufgeklappt; rechts am Namen die Art (☁️ Cloud, 💻 lokal, ⚜️ Git-Repo, 📡 Netz), Version und Pfad beim Überfahren; ein fehlender oder nicht gebundener Workspace steht gedimmt. ⋯ an der Titelzeile bietet „Workspace hinzufügen“, ⋯ an einem Workspace „Session starten“, „Info“ (Pfad, Art mit Cloud-Dienst, Version, GitHub-Ort) und „Aus der Liste nehmen“; Hinzufügen öffnet den Ordnerdialog von macOS, Wegnehmen fragt in einem Dialog nach, und erst nach deiner Bestätigung ändert die Mod die Liste mit `aibos --workspaces add|remove`.
- 🗂️ **Projekt:** der Baum des Projekts der Session.

Workspaces und Hubs sammelt die Mod beim Start der Session, mit ↻ und am Ende eines Zuges, der die Workspace-Liste mit `aibos --workspaces` geändert hat; suchen kannst du mit `aibos --workspaces --scan`.

Das Cockpit liest nur, ruft das Modell nie auf und bringt nichts in den Kontext: Die Anzeige kostet keine Tokens. `/cockpit` öffnet die Leiste und gibt eine kurze Zusammenfassung als Text aus.

## Voraussetzung

AIBOS ab v0.8, ein gebundener Vault und Claude Code mit der CLI `claude` im `PATH`. Die Leiste erscheint nur in der Desktop-App von Claude Code.

## Installieren

Im Chat:

```
installiere den Mod aibos-cockpit
```

Oder im Terminal:

```bash
~/.aibos/bin/aibos --mod install mod-aibos-cockpit
```

AIBOS holt das Paket bei Bedarf und meldet die Mod nach Plan und Ja bei Claude Code an. Sie wirkt dann für alle Sessions des Rechners, nach `/reload-plugins` oder im nächsten Chat.

Abmelden: „deinstalliere den Mod aibos-cockpit“ bzw. `aibos --mod uninstall mod-aibos-cockpit`.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `manifest.yaml` | Paket `type: mod` |
| `mod/.claude-plugin/plugin.json` | die Mod `aibos-cockpit` |
| `mod/.claude-plugin/marketplace.json` | Marketplace `mod-aibos-cockpit` mit der Mod als einzigem Plugin |
| `mod/hooks/` | `hooks.json`, das Modul `register.tsx` und seine Tests |
| `mod/types/index.d.ts` | Typvertrag für den Zustand der Mod |

## Lizenz

Apache-2.0, siehe `LICENSE` und `NOTICE`.
