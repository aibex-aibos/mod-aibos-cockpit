// Lesen der Daten für das AIBOS Cockpit (Spec 01: Leiste, Fehlerfälle; Memo 14: F8–F10).
// Reine Funktionen: Dateien kommen über einen Leser herein, damit Tests ohne $ auskommen.

export type Yaml = string | number | boolean | null | Yaml[] | { [key: string]: Yaml }

/** Liest eine Datei; `null` heißt: es gibt sie nicht. Wirft, wenn sie nicht lesbar ist. */
export type ReadText = (path: string) => Promise<string | null>

export type ConfigFile = {
  /** Ordner, der die Datei `.aibos/config.yaml` bzw. `.aibos/lock.yaml` hat. */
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

// ---------------------------------------------------------------------------
// Kleiner YAML-Leser (F15): Schlüssel, eingerückte Abschnitte, Listen mit "- ",
// Einträge "- name: wert", Listen in eckigen Klammern, Zeichenketten in Anführungszeichen,
// Kommentare. Mehr kommt in config.yaml und lock.yaml von AIBOS nicht vor.
// ---------------------------------------------------------------------------

type Line = { indent: number; text: string; no: number }

function stripComment(s: string): string {
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '#' && (i === 0 || s[i - 1] === ' ')) {
      return s.slice(0, i)
    }
  }
  if (quote) throw new Error('Anführungszeichen nicht geschlossen')
  return s
}

function scalar(raw: string): Yaml {
  const s = raw.trim()
  if (s === '') return null
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.length < 2) throw new Error(`Wert nicht lesbar: ${s}`)
    return s.slice(1, -1)
  }
  if (s.startsWith('[')) {
    if (!s.endsWith(']')) throw new Error(`Liste nicht geschlossen: ${s}`)
    const inner = s.slice(1, -1).trim()
    return inner === '' ? [] : inner.split(',').map(x => scalar(x))
  }
  if (s.startsWith('{')) {
    if (!s.endsWith('}')) throw new Error(`Abschnitt nicht geschlossen: ${s}`)
    const inner = s.slice(1, -1).trim()
    const out: { [key: string]: Yaml } = {}
    if (inner === '') return out
    for (const part of inner.split(',')) {
      const i = part.indexOf(':')
      if (i < 0) throw new Error(`Eintrag ohne ":": ${part.trim()}`)
      out[part.slice(0, i).trim()] = scalar(part.slice(i + 1))
    }
    return out
  }
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null' || s === '~') return null
  if (/^-?\d+$/.test(s)) return Number(s)
  return s
}

function splitKey(text: string, no: number): [string, string] {
  const m = /^("[^"]*"|'[^']*'|[^:]+?):(\s+(.*))?$/.exec(text)
  const raw = m?.[1]
  if (raw === undefined) throw new Error(`Zeile ${no}: kein Schlüssel`)
  return [raw.replace(/^["']|["']$/g, ''), m?.[3] ?? '']
}

function isItem(line: Line | undefined, indent: number): line is Line {
  return line !== undefined && line.indent === indent && (line.text.startsWith('- ') || line.text === '-')
}

function block(lines: Line[], start: number, indent: number): [Yaml, number] {
  let i = start
  if (isItem(lines[i], indent)) {
    const list: Yaml[] = []
    for (let line = lines[i]; isItem(line, indent); line = lines[i]) {
      const rest = line.text.slice(1).trim()
      const next = lines[i + 1]
      if (rest === '') {
        if (!next || next.indent <= indent) {
          list.push(null)
          i++
        } else {
          const [v, j] = block(lines, i + 1, next.indent)
          list.push(v)
          i = j
        }
      } else if (/^[^"'\[{][^:]*:(\s|$)/.test(rest)) {
        const [k, v] = splitKey(rest, line.no)
        list.push({ [k]: scalar(v) })
        i++
      } else {
        list.push(scalar(rest))
        i++
      }
    }
    return [list, i]
  }
  const map: { [key: string]: Yaml } = {}
  for (let line = lines[i]; line !== undefined && line.indent === indent; line = lines[i]) {
    if (line.text.startsWith('- ')) throw new Error(`Zeile ${line.no}: Liste und Schlüssel gemischt`)
    const [k, v] = splitKey(line.text, line.no)
    const next = lines[i + 1]
    if (v === '' && next && next.indent > indent) {
      const [child, j] = block(lines, i + 1, next.indent)
      map[k] = child
      i = j
    } else if (v === '' && isItem(next, indent)) {
      const [child, j] = block(lines, i + 1, indent)
      map[k] = child
      i = j
    } else {
      map[k] = scalar(v)
      i++
    }
  }
  const after = lines[i]
  if (after && after.indent > indent) throw new Error(`Zeile ${after.no}: Einrückung passt nicht`)
  return [map, i]
}

/** Liest YAML in der Form von AIBOS; wirft bei allem, was es nicht versteht. */
export function parseYaml(text: string): { [key: string]: Yaml } {
  const lines: Line[] = []
  text.split('\n').forEach((raw, idx) => {
    if (raw.includes('\t')) throw new Error(`Zeile ${idx + 1}: Tabulator`)
    const t = stripComment(raw).trimEnd()
    if (t.trim() === '') return
    lines.push({ indent: t.length - t.trimStart().length, text: t.trim(), no: idx + 1 })
  })
  const first = lines[0]
  if (first === undefined) return {}
  const [value, end] = block(lines, 0, first.indent)
  const rest = lines[end]
  if (rest) throw new Error(`Zeile ${rest.no}: Einrückung passt nicht`)
  if (Array.isArray(value) || value === null || typeof value !== 'object') {
    throw new Error('oberste Ebene ist kein Abschnitt')
  }
  return value
}

// ---------------------------------------------------------------------------
// Kette, Hubs, Bausteine, Einstellungen
// ---------------------------------------------------------------------------

function parent(dir: string): string | undefined {
  if (dir === '/' || dir === '') return undefined
  const i = dir.replace(/\/+$/, '').lastIndexOf('/')
  return i <= 0 ? '/' : dir.slice(0, i)
}

async function readYaml(read: ReadText, path: string): Promise<{ data?: { [key: string]: Yaml }; error?: string } | null> {
  let text: string | null
  try {
    text = await read(path)
  } catch {
    return { error: `${path} nicht lesbar` }
  }
  if (text === null) return null
  try {
    return { data: parseYaml(text) }
  } catch (err) {
    return { error: `${path} nicht lesbar (${err instanceof Error ? err.message : String(err)})` }
  }
}

/**
 * Kette (F8): vom Ordner `cwd` aufwärts jeder Ordner mit `.aibos/config.yaml`, bis zur
 * Vault-Root (die Datei hat `aibos:`). Das erste Element ist das nächstgelegene.
 */
export async function readChain(cwd: string, read: ReadText): Promise<{ chain: ConfigFile[]; vaultRoot?: string }> {
  const chain: ConfigFile[] = []
  let dir: string | undefined = cwd
  while (dir !== undefined) {
    const got = await readYaml(read, `${dir === '/' ? '' : dir}/.aibos/config.yaml`)
    if (got) {
      chain.push({ dir, ...got })
      if (got.data && 'aibos' in got.data) return { chain, vaultRoot: dir }
    }
    dir = parent(dir)
  }
  return { chain }
}

/** Bis AIBOS 0.8 gilt der alte Hub aibex-aios als aibex-aibos (Spec 06, Hubs). */
function hubName(name: string): string {
  return name === 'aibex-aios' ? 'aibex-aibos' : name
}

function hubEntries(list: Yaml | undefined, origin: 'Vault' | 'Home'): Hub[] {
  if (!Array.isArray(list)) return []
  const out: Hub[] = []
  for (const item of list) {
    if (typeof item === 'string') {
      const name = hubName(item)
      out.push({ name, url: `https://github.com/${name}`, origin })
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const [name, url] of Object.entries(item)) {
        out.push({ name: hubName(name), url: String(url), origin })
      }
    }
  }
  return out
}

/** Hub-Liste nach Spec 06 von AIBOS: erst Vault-Root, dann Home; gleicher Name: Vault gilt; ohne Eintrag aibex-aibos. */
export function hubsOf(vault: ConfigFile | undefined, home: ConfigFile | undefined): { hubs: Hub[]; error?: string } {
  const errors = [vault?.error, home?.error].filter(Boolean) as string[]
  const vaultList = vault?.data?.hubs
  const homeList = home?.data?.hubs
  if (vaultList === undefined && homeList === undefined) {
    return {
      hubs: [{ name: 'aibex-aibos', url: 'https://github.com/aibex-aibos', origin: 'default' }],
      error: errors[0],
    }
  }
  const hubs = hubEntries(vaultList, 'Vault')
  for (const h of hubEntries(homeList, 'Home')) {
    if (!hubs.some(x => x.name === h.name)) hubs.push(h)
  }
  return { hubs, error: errors[0] }
}

/** Assistent der Session: nächstgelegener Eintrag `assistant` der Kette (F10). */
export function assistantOf(chain: ConfigFile[]): string | undefined {
  for (const c of chain) {
    const a = c.data?.assistant
    if (typeof a === 'string' && a !== '') return a
  }
  return undefined
}

/** Pakete aus `.aibos/lock.yaml` der Ordner der Kette. */
export async function readPackages(chain: ConfigFile[], read: ReadText): Promise<{ packages: Package[]; error?: string }> {
  const packages: Package[] = []
  let error: string | undefined
  for (const c of chain) {
    const got = await readYaml(read, `${c.dir}/.aibos/lock.yaml`)
    if (!got) continue
    if (got.error) {
      error ??= got.error
      continue
    }
    const list = got.data?.packages
    if (!list || typeof list !== 'object' || Array.isArray(list)) continue
    for (const [name, entry] of Object.entries(list)) {
      const e = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry : {}
      const source = typeof e.hub === 'string' ? hubName(e.hub) : typeof e.from === 'string' ? `from ${e.from}` : ''
      packages.push({ name, version: String(e.version ?? ''), source, project: c.dir })
    }
  }
  return { packages, error }
}

function show(v: Yaml): string {
  if (Array.isArray(v)) return `[${v.length}]`
  if (v !== null && typeof v === 'object') return `{${Object.keys(v).length}}`
  return String(v)
}

/** Einstellungen (F9): je Datei die Schlüssel der obersten Ebene mit Wert. */
export function settingsOf(chain: ConfigFile[], home: ConfigFile | undefined, homeLabel: string): SettingsGroup[] {
  const files = [...chain.map(c => ({ c, origin: c.dir })), ...(home ? [{ c: home, origin: homeLabel }] : [])]
  return files.map(({ c, origin }) => ({
    origin,
    error: c.error,
    settings: c.data ? Object.entries(c.data).map(([key, value]) => ({ key, value: show(value) })) : [],
  }))
}

/** Alles für die Abschnitte Hubs, Bausteine und Einstellungen. */
export async function readData(cwd: string, home: string, read: ReadText): Promise<Data> {
  const { chain, vaultRoot } = await readChain(cwd, read)
  const homeGot = await readYaml(read, `${home}/.aibos/config.yaml`)
  const homeFile: ConfigFile | undefined = homeGot ? { dir: home, ...homeGot } : undefined
  const vaultFile = vaultRoot ? chain.find(c => c.dir === vaultRoot) : undefined
  const { hubs, error: hubsError } = hubsOf(vaultFile, homeFile)
  const { packages, error: packagesError } = await readPackages(chain, read)
  return {
    chain,
    vaultRoot,
    hubs,
    hubsError,
    assistant: assistantOf(chain),
    packages,
    packagesError,
    settings: settingsOf(chain, homeFile, '~'),
  }
}
