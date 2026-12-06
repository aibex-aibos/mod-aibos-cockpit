// Typvertrag der Mod aibos-cockpit; die Werte in $.state folgen ab Schritt 4.

export type CockpitSection = 'hubs' | 'bausteine' | 'einstellungen' | 'workspaces'

declare module 'claude-code' {
  interface PluginState {
    'aibos-cockpit': {}
  }
}
