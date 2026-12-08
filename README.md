# mod-aibos-cockpit

Eine Mod für Claude Code als Paket von AIbex AIBOS. Sie zeigt in der Desktop-App eine Seitenleiste **AIBOS Cockpit** mit sechs klappbaren Abschnitten:

- 🧩 **Bausteine:** der Assistent der Session und die geholten Pakete, nach Art gruppiert.
- ⚙️ **Einstellungen:** die `.aibos/config.yaml` der Kette, nur zur Anzeige.
- 🌐 **Hubs:** die Hub-Liste von AIBOS mit Herkunft.
- 📊 **Monitor:** Tokens und Kosten des letzten Zugs und der Session, dazu der Kontext.
- 🏵️ **Workspaces:** die Workspaces des Rechners als Bäume, bei Bedarf aufgeklappt.
- 🗂️ **Projekt:** der Baum des Projekts der Session.

Das Cockpit liest nur, ruft das Modell nie auf und bringt nichts in den Kontext: Die Anzeige kostet keine Tokens. `/cockpit` öffnet die Leiste und gibt eine kurze Zusammenfassung als Text aus.

## Voraussetzung

AIBOS ab v0.7.1, ein gebundener Vault und Claude Code mit der CLI `claude` im `PATH`. Die Leiste erscheint nur in der Desktop-App von Claude Code.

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
