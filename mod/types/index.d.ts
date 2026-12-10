// Typvertrag der Mod aibos-cockpit: die Blaupause in $.state (Spec 01, Sammeln und Blaupause).

export type CockpitSection = 'toolkit' | 'einstellungen' | 'hubs' | 'monitor' | 'kommando' | 'workspaces' | 'projekt'

export type Yaml = string | number | boolean | null | Yaml[] | { [key: string]: Yaml }

export type ConfigFile = {
  /** Ordner, der die Datei `.aibos/config.yaml` hat. */
  dir: string
  /** Inhalt, wenn lesbar. */
  data?: { [key: string]: Yaml }
  /** Hinweis, wenn nicht lesbar. */
  error?: string
}

/** Ein Eintrag der wirksamen Hub-Liste aus `aibos --hubs --json` (Spec 02, Hubs). */
export type Hub = { name: string; url: string; origin: string; shadowed: boolean }
export type Package = { name: string; version: string; source: string; project: string }
export type Setting = { key: string; value: string }
export type SettingsGroup = { origin: string; settings: Setting[]; error?: string }

export type Data = {
  chain: ConfigFile[]
  vaultRoot?: string
  assistant?: string
  packages: Package[]
  packagesError?: string
  settings: SettingsGroup[]
}

/** Ein Eintrag der Workspace-Liste aus `aibos --workspaces --json` (Spec 02, Workspaces). */
export type Workspace = {
  name: string
  root: string
  /** Art: lokal, cloud, aibos, netz. */
  kind: string
  /** Stand: ok, missing, unbound. */
  state: string
  version?: string
}

export type Blueprint = {
  /** Toolkit, Einstellungen; fehlt vor dem ersten Sammeln. */
  data?: Data
  /** Ergebnis des letzten Aufrufs von `aibos --hubs --json`. */
  hubs: Hub[]
  hubsError?: string
  /** Ergebnis der letzten Suche nach Workspaces. */
  workspaces: Workspace[]
  workspacesError?: string
  /** Projekt der Session: vom Arbeitsverzeichnis aufwärts der erste Ordner mit `@/`. */
  project?: string
  /** Ob schon einmal gesucht wurde. */
  isSearched: boolean
  /** Läuft gerade ein Sammeln. */
  isCollecting: boolean
  /** Ende des letzten Sammelns, Millisekunden seit der Epoche. */
  collectedAt?: number
}

/** Ein Eintrag einer Ebene im Baum (Spec 01, Baum). */
export type TreeEntry = {
  name: string
  path: string
  isDir: boolean
  /** Ordner mit `@/`. */
  isProject: boolean
  /** Ordner mit einem Eintrag `.git`. */
  isGit: boolean
}

export type TreeLevel = { entries: TreeEntry[]; error?: string }

export type Tree = {
  /** Aufgeklappte Ordner, je Pfad; ein Workspace mit seiner Vault-Root. */
  open: { [path: string]: boolean }
  /** Zuletzt gelesene Ebenen, je Pfad des Ordners. */
  levels: { [path: string]: TreeLevel }
  /** Ordner, dessen Menü (⋯) offen ist. */
  menu?: string
}

/** Karte Info eines Workspace (Spec 02, Menüs der Workspaces): Vault-Root und Zeilen; ohne `id` keine Karte. */
export type Info = { id?: string; lines: string[] }

/** Die Datei, die das Pane der Ansicht zeigt: nur lesend. */
export type Viewer = {
  path?: string
  text?: string
  /** Hinweis statt des Inhalts (nicht lesbar, Binärdatei). */
  error?: string
  /** Nur der Anfang der Datei ist gelesen. */
  isCut: boolean
  isReading: boolean
}

/** Zugeklappte Gruppen des Toolkits (Assistenten, Skills, …), je Titel; ohne Eintrag aufgeklappt. */
export type ClosedGroups = { [title: string]: boolean }

/** Tokens eines Zuges: Input ohne Cache, aus dem Cache gelesen, in den Cache geschrieben, Output. */
export type Tokens = { input: number; cacheRead: number; cacheWrite: number; output: number }

/** Abschnitt Monitor: Verbrauch der Session, wie die Engine ihn meldet (Memo 26). */
export type Monitor = {
  /** Der letzte Zug der Hauptschleife, der Tokens verbraucht hat. */
  last?: Tokens
  /** Summe der Züge der Hauptschleife, seit die Mod in dieser Session läuft. */
  total: Tokens
  turns: number
  /** Kosten der Session wie /cost, eine Schätzung, in US-Dollar. */
  costUsd?: number
  /** Kosten des letzten Zuges: Zuwachs von costUsd seit der Messung davor. */
  lastCostUsd?: number
  hasUnknownPrice?: boolean
  /** Füllung des Kontextfensters. */
  contextTokens?: number
  contextWindow?: number
  contextPercent?: number
}

/** Welche Abschnitte aufgeklappt sind. */
export type OpenSections = { [S in CockpitSection]: boolean }

declare module 'claude-code' {
  interface PluginState {
    'aibos-cockpit': { blueprint: Shaped<Blueprint>; sections: Shaped<OpenSections>; tree: Shaped<Tree>; viewer: Shaped<Viewer>; groups: Shaped<ClosedGroups>; monitor: Shaped<Monitor>; info: Shaped<Info> }
  }
}
