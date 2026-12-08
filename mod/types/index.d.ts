// Typvertrag der Mod aibos-cockpit: die Blaupause in $.state (Spec 01, Sammeln und Blaupause).

export type CockpitSection = 'hubs' | 'bausteine' | 'einstellungen' | 'workspaces' | 'projekt'

export type Yaml = string | number | boolean | null | Yaml[] | { [key: string]: Yaml }

export type ConfigFile = {
  /** Ordner, der die Datei `.aibos/config.yaml` hat. */
  dir: string
  /** Inhalt, wenn lesbar. */
  data?: { [key: string]: Yaml }
  /** Hinweis, wenn nicht lesbar. */
  error?: string
}

export type Hub = { name: string; url: string; origin: 'Vault' | 'Home' | 'default' }
export type Package = { name: string; version: string; source: string; project: string }
export type Setting = { key: string; value: string }
export type SettingsGroup = { origin: string; settings: Setting[]; error?: string }

export type Data = {
  chain: ConfigFile[]
  vaultRoot?: string
  hubs: Hub[]
  hubsError?: string
  assistant?: string
  packages: Package[]
  packagesError?: string
  settings: SettingsGroup[]
}

export type Workspace = { name: string; root: string }

export type Blueprint = {
  /** Hubs, Bausteine, Einstellungen; fehlt vor dem ersten Sammeln. */
  data?: Data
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

/** Zugeklappte Gruppen der Bausteine (Assistenten, Skills, …), je Titel; ohne Eintrag aufgeklappt. */
export type ClosedGroups = { [title: string]: boolean }

/** Welche Abschnitte aufgeklappt sind. */
export type OpenSections = { [S in CockpitSection]: boolean }

declare module 'claude-code' {
  interface PluginState {
    'aibos-cockpit': { blueprint: Shaped<Blueprint>; sections: Shaped<OpenSections>; tree: Shaped<Tree>; viewer: Shaped<Viewer>; groups: Shaped<ClosedGroups> }
  }
}
