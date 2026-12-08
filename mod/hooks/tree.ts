import type { TreeEntry, TreeLevel } from '../types'

// Baum eines Workspace (Spec 01, Baum): eine Ebene je Aufklappen, gelesen außerhalb des Zeichnens.

/** Ein Eintrag, wie `$.fs.list` ihn nennt. */
export type ListedEntry = { name: string; kind: 'file' | 'dir' | 'other' }
/** Listet einen Ordner; wirft, wenn er nicht lesbar ist. */
export type ListDir = (path: string) => Promise<ListedEntry[]>
/** Art dessen, wohin ein Pfad führt, oder `null`, wenn es ihn nicht gibt. */
export type KindOf = (path: string) => Promise<'file' | 'dir' | 'other' | null>

/** Ausgeblendet: Namen mit `.` am Anfang und der Ordner `@Secret`. */
export function isHidden(name: string, isDir: boolean): boolean {
  return name.startsWith('.') || (isDir && name === '@Secret')
}

/** Ordner vor Dateien, je alphabetisch ohne Rücksicht auf Groß- und Kleinschreibung. */
export function sortEntries(entries: TreeEntry[]): TreeEntry[] {
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    const x = a.name.toLowerCase()
    const y = b.name.toLowerCase()
    return x < y ? -1 : x > y ? 1 : a.name < b.name ? -1 : a.name > b.name ? 1 : 0
  })
}

/**
 * Liest eine Ebene: die sichtbaren Einträge, je Ordner ob er ein Projekt (`@/`) oder ein Git-Repo
 * (`.git`) ist. Vom Inhalt von `.git` wird nichts gelesen (Spec 01, Erlaubnisliste 4). Wirft nie.
 */
export async function readLevel(path: string, list: ListDir, kindOf: KindOf): Promise<TreeLevel> {
  let listed: ListedEntry[]
  try {
    listed = await list(path)
  } catch (err) {
    return { entries: [], error: `nicht lesbar (${err instanceof Error ? err.message : String(err)})` }
  }
  const visible = listed.filter(e => !isHidden(e.name, e.kind === 'dir'))
  const entries = await Promise.all(
    visible.map(async (e): Promise<TreeEntry> => {
      const full = `${path}/${e.name}`
      if (e.kind !== 'dir') return { name: e.name, path: full, isDir: false, isProject: false, isGit: false }
      const [at, git] = await Promise.all([kindOf(`${full}/@`), kindOf(`${full}/.git`)])
      return { name: e.name, path: full, isDir: true, isProject: at === 'dir', isGit: git !== null }
    }),
  )
  return { entries: sortEntries(entries) }
}

/** Die Pfade, die mit `path` zuklappen: er selbst und alles darunter. */
export function closing(open: { [path: string]: boolean }, path: string): string[] {
  return Object.keys(open).filter(p => p === path || p.startsWith(`${path}/`))
}

/** Projekt der Session: vom Ordner `cwd` aufwärts der erste Ordner mit `@/`. Wirft nie. */
export async function projectOf(cwd: string, kindOf: KindOf): Promise<string | undefined> {
  let dir = cwd.replace(/\/+$/, '')
  while (dir) {
    try {
      if ((await kindOf(`${dir}/@`)) === 'dir') return dir
    } catch {
      // nicht lesbar: weiter aufwärts
    }
    dir = dir.slice(0, dir.lastIndexOf('/'))
  }
  return undefined
}

/** Höchstens so viele Bytes einer Datei liest die Ansicht. */
export const VIEW_BYTES = 256 * 1024
/** Höchstens so viele Zeichen zeichnet die Ansicht (eine Zeichnung trägt 100000). */
const VIEW_CHARS = 90000

/** Der Markdown-Text, den die Ansicht für eine Datei zeichnet. */
export function viewText(path: string, text: string, isCut: boolean): string {
  const cut = text.length > VIEW_CHARS || isCut
  const body = text.length > VIEW_CHARS ? text.slice(0, VIEW_CHARS) : text
  const note = cut ? '\n\n*… gekürzt: nur der Anfang der Datei*' : ''
  if (/\.(md|markdown)$/i.test(path)) return body + note
  const runs = body.match(/`+/g) ?? []
  const fence = '`'.repeat(Math.max(3, ...runs.map(r => r.length + 1)))
  return `${fence}\n${body}\n${fence}${note}`
}
