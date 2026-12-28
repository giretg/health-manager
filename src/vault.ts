import os from 'node:os'
import path from 'node:path'
import YAML from 'yaml'
import { WIKI_MD } from './templates.js'
import { type Storage, normalizePath, listRecursive } from './storage.js'

/**
 * A wiki-tár szerkezete (helyi mappában vagy a felhasználó Google Drive-jában):
 *   Bedobo/            ide kerülnek az új leletek
 *   sources/           az eredeti fájlok, változatlanul (soha nem törlődnek)
 *   wiki/              a Markdown oldalak (WIKI.md szabály, index.md és log.md generált)
 *   wiki-nezegeto.html a böngészhető wiki nézegető
 *   exports/           nyomtatható összefoglalók
 *   .healthwiki/       forrásnyilvántartás, kinyert szöveg, változásnapló, verziók, oldaljegyzék
 */
export type SourceStatus = 'inbox' | 'processing' | 'done' | 'reprocess'
export type SourceKind = 'pdf' | 'text' | 'image' | 'human_note'

export type SourceEntry = {
  id: string
  kind: SourceKind
  fileName: string
  storedAs: string
  sha256: string
  addedAt: string
  pageCount: number
  lowTextPages: number[]
  status: SourceStatus
  pagesWritten: string[]
  processedAt?: string
  reprocessReason?: string
  occasion?: string
}

export type SourceRef = { id: string; page?: number; section?: string }

export type PageFrontmatter = {
  type: string
  title: string
  summary: string
  sources: SourceRef[]
  source_date?: string
  version: number
  updated: string
  [key: string]: unknown
}

export type WikiPage = { path: string; fm: PageFrontmatter; body: string }
export type PageMeta = { path: string; type: string; title: string; summary: string; version: number }

export type ChangeEntry = {
  seq: number
  at: string
  path: string
  action: 'create' | 'update' | 'delete' | 'revert' | 'move'
  fromVersion: number | null
  toVersion: number | null
  sourceIds: string[]
  logEntry: string
  revertOf?: number
  /** Áthelyezésnél az oldal korábbi útvonala. */
  movedFrom?: string
}

export const GENERATED = new Set(['index.md', 'log.md', 'WIKI.md'])

export const DIRS = {
  drop: 'Bedobo',
  dropDone: 'Bedobo/betoltve',
  dropFailed: 'Bedobo/nem-olvashato',
  sources: 'sources',
  wiki: 'wiki',
  exports: 'exports',
  meta: '.healthwiki',
  text: '.healthwiki/text',
  versions: '.healthwiki/versions',
} as const
const REGISTRY = '.healthwiki/sources.json'
const CHANGES = '.healthwiki/changes.jsonl'
const MANIFEST = '.healthwiki/pages.json'

export class Vault {
  private manifestCache: PageMeta[] | null = null

  constructor(readonly storage: Storage) {}

  get root() { return this.storage.location }

  static defaultRoot(): string {
    const fromEnv = process.env.HEALTHWIKI_DIR?.trim()
    // A Claude Desktop be nem helyettesített változót (${...}) is átadhat: ilyenkor az alapmappa.
    if (fromEnv && !fromEnv.includes('${')) return path.resolve(fromEnv.replace(/^~(?=$|[\\/])/, os.homedir()))
    return path.join(os.homedir(), 'Documents', 'Egeszseg-wiki')
  }

  async init(): Promise<void> {
    for (const dir of [DIRS.drop, DIRS.sources, DIRS.wiki, DIRS.exports, DIRS.text, DIRS.versions]) await this.storage.mkdirp(dir)
    if (!(await this.storage.exists(`${DIRS.wiki}/WIKI.md`))) await this.storage.writeText(`${DIRS.wiki}/WIKI.md`, WIKI_MD)
    if (!(await this.storage.exists(REGISTRY))) await this.storage.writeText(REGISTRY, '[]\n')
    if (!(await this.storage.exists(CHANGES))) await this.storage.writeText(CHANGES, '')
  }

  // ---------- forrásnyilvántartás ----------
  async sources(): Promise<SourceEntry[]> {
    return JSON.parse((await this.storage.readText(REGISTRY)) ?? '[]') as SourceEntry[]
  }

  async saveSources(list: SourceEntry[]): Promise<void> {
    await this.storage.writeText(REGISTRY, JSON.stringify(list, null, 2) + '\n')
  }

  async source(id: string): Promise<SourceEntry | undefined> {
    return (await this.sources()).find((s) => s.id === id)
  }

  async updateSource(id: string, patch: Partial<SourceEntry>): Promise<SourceEntry> {
    const list = await this.sources()
    const i = list.findIndex((s) => s.id === id)
    if (i < 0) throw new UserError(`Nincs ilyen forrás: ${id}`)
    list[i] = { ...list[i], ...patch }
    await this.saveSources(list)
    return list[i]
  }

  async sourceText(id: string): Promise<string[]> {
    const raw = await this.storage.readText(`${DIRS.text}/${id}.json`)
    return raw ? (JSON.parse(raw) as string[]) : []
  }

  async writeSourceText(id: string, pages: string[]): Promise<void> {
    await this.storage.writeText(`${DIRS.text}/${id}.json`, JSON.stringify(pages))
  }

  // ---------- wikioldalak ----------
  pageKey(p: string): string {
    let rel: string
    try { rel = normalizePath(p) } catch { throw new UserError(`Érvénytelen útvonal: ${p}`) }
    if (!rel || rel !== p) throw new UserError(`Érvénytelen útvonal: ${p}`)
    return `${DIRS.wiki}/${rel}`
  }

  async readRaw(p: string): Promise<string | null> {
    return this.storage.readText(this.pageKey(p))
  }

  async readPage(p: string): Promise<WikiPage | null> {
    const raw = await this.readRaw(p)
    return raw === null ? null : parsePage(p, raw)
  }

  async writePage(page: WikiPage): Promise<void> {
    await this.storage.writeText(this.pageKey(page.path), serializePage(page))
    await this.updateManifest(page.path, page)
  }

  async deletePage(p: string): Promise<void> {
    await this.storage.remove(this.pageKey(p))
    await this.updateManifest(p, null)
  }

  async listPages(): Promise<WikiPage[]> {
    const out: WikiPage[] = []
    for (const key of await listRecursive(this.storage, DIRS.wiki)) {
      if (!key.endsWith('.md')) continue
      const rel = key.slice(DIRS.wiki.length + 1)
      if (GENERATED.has(rel)) continue
      const raw = await this.storage.readText(key)
      if (raw !== null) out.push(parsePage(rel, raw))
    }
    return out.sort((a, b) => a.path.localeCompare(b.path))
  }

  /** Az oldalak címe és összefoglalója egy jegyzékből: a Drive-on így nem kell minden oldalt letölteni. */
  async pageMeta(): Promise<PageMeta[]> {
    if (this.manifestCache) return this.manifestCache
    const raw = await this.storage.readText(MANIFEST)
    if (raw) return (this.manifestCache = JSON.parse(raw) as PageMeta[])
    return this.rebuildManifest()
  }

  async rebuildManifest(pages?: WikiPage[]): Promise<PageMeta[]> {
    const list = (pages ?? (await this.listPages())).map(toMeta)
    await this.storage.writeText(MANIFEST, JSON.stringify(list, null, 1))
    return (this.manifestCache = list)
  }

  private async updateManifest(p: string, page: WikiPage | null) {
    const list = (await this.pageMeta()).filter((m) => m.path !== p)
    if (page) list.push(toMeta(page))
    list.sort((a, b) => a.path.localeCompare(b.path))
    await this.storage.writeText(MANIFEST, JSON.stringify(list, null, 1))
    this.manifestCache = list
  }

  // ---------- verziók és változásnapló ----------
  versionKey(p: string, version: number): string {
    return `${DIRS.versions}/${p.replace(/\//g, '__')}@v${version}.md`
  }

  async snapshot(page: WikiPage): Promise<void> {
    await this.storage.writeText(this.versionKey(page.path, page.fm.version), serializePage(page))
  }

  async readVersion(p: string, version: number): Promise<WikiPage | null> {
    const raw = await this.storage.readText(this.versionKey(p, version))
    if (raw === null) {
      const current = await this.readPage(p)
      return current && current.fm.version === version ? current : null
    }
    return parsePage(p, raw)
  }

  async changes(): Promise<ChangeEntry[]> {
    const raw = (await this.storage.readText(CHANGES)) ?? ''
    return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l) as ChangeEntry)
  }

  async appendChange(entry: Omit<ChangeEntry, 'seq' | 'at'>): Promise<ChangeEntry> {
    const all = await this.changes()
    const full: ChangeEntry = { seq: (all.at(-1)?.seq ?? 0) + 1, at: new Date().toISOString(), ...entry }
    await this.storage.appendText(CHANGES, JSON.stringify(full) + '\n')
    return full
  }
}

export class UserError extends Error {}

function toMeta(p: WikiPage): PageMeta {
  return { path: p.path, type: p.fm.type, title: p.fm.title, summary: p.fm.summary, version: p.fm.version }
}

export function parsePage(p: string, raw: string): WikiPage {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (!m) return { path: p, fm: { type: 'unknown', title: p, summary: '', sources: [], version: 0, updated: '' }, body: raw }
  const fm = (YAML.parse(m[1]) ?? {}) as PageFrontmatter
  fm.sources = Array.isArray(fm.sources) ? fm.sources : []
  fm.version = Number(fm.version ?? 1)
  if (fm.source_date !== undefined) fm.source_date = String(fm.source_date)
  return { path: p, fm, body: m[2].replace(/^\n/, '') }
}

export function serializePage(page: WikiPage): string {
  return `---\n${YAML.stringify(page.fm).trimEnd()}\n---\n\n${page.body.trimEnd()}\n`
}
