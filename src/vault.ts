import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import YAML from 'yaml'
import { WIKI_MD } from './templates.js'

/**
 * A wiki-tár egy sima mappa a felhasználó gépén:
 *   Bedobo/            ide húzza a felhasználó az új leleteket
 *   sources/           az eredeti fájlok, változatlanul (soha nem törlődnek)
 *   wiki/              a Markdown oldalak (WIKI.md szabály, index.md és log.md generált)
 *   exports/           nyomtatható összefoglalók
 *   .healthwiki/       forrásnyilvántartás, kinyert szöveg, változásnapló, verziók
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

export type ChangeEntry = {
  seq: number
  at: string
  path: string
  action: 'create' | 'update' | 'delete' | 'revert'
  fromVersion: number | null
  toVersion: number | null
  sourceIds: string[]
  logEntry: string
  revertOf?: number
}

export const GENERATED = new Set(['index.md', 'log.md', 'WIKI.md'])

export class Vault {
  constructor(readonly root: string) {}

  static defaultRoot(): string {
    const fromEnv = process.env.HEALTHWIKI_DIR?.trim()
    // A Claude Desktop be nem helyettesített változót (${...}) is átadhat: ilyenkor az alapmappa.
    if (fromEnv && !fromEnv.includes('${')) return path.resolve(fromEnv.replace(/^~(?=$|[\\/])/, os.homedir()))
    return path.join(os.homedir(), 'Documents', 'Egeszseg-wiki')
  }

  get dropDir() { return path.join(this.root, 'Bedobo') }
  get sourcesDir() { return path.join(this.root, 'sources') }
  get wikiDir() { return path.join(this.root, 'wiki') }
  get exportsDir() { return path.join(this.root, 'exports') }
  get metaDir() { return path.join(this.root, '.healthwiki') }
  get textDir() { return path.join(this.metaDir, 'text') }
  get versionsDir() { return path.join(this.metaDir, 'versions') }
  get registryFile() { return path.join(this.metaDir, 'sources.json') }
  get changesFile() { return path.join(this.metaDir, 'changes.jsonl') }

  async init(): Promise<void> {
    for (const dir of [this.dropDir, this.sourcesDir, this.wikiDir, this.exportsDir, this.textDir, this.versionsDir]) {
      await fs.mkdir(dir, { recursive: true })
    }
    const wikiMd = path.join(this.wikiDir, 'WIKI.md')
    if (!(await exists(wikiMd))) await fs.writeFile(wikiMd, WIKI_MD, 'utf8')
    if (!(await exists(this.registryFile))) await fs.writeFile(this.registryFile, '[]\n', 'utf8')
    if (!(await exists(this.changesFile))) await fs.writeFile(this.changesFile, '', 'utf8')
  }

  // ---------- forrásnyilvántartás ----------
  async sources(): Promise<SourceEntry[]> {
    return JSON.parse(await fs.readFile(this.registryFile, 'utf8')) as SourceEntry[]
  }

  async saveSources(list: SourceEntry[]): Promise<void> {
    await writeAtomic(this.registryFile, JSON.stringify(list, null, 2) + '\n')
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
    const file = path.join(this.textDir, `${id}.json`)
    if (!(await exists(file))) return []
    return JSON.parse(await fs.readFile(file, 'utf8')) as string[]
  }

  // ---------- wikioldalak ----------
  pageFile(p: string): string {
    const file = path.resolve(this.wikiDir, p)
    if (!file.startsWith(this.wikiDir + path.sep)) throw new UserError(`Érvénytelen útvonal: ${p}`)
    return file
  }

  async readPage(p: string): Promise<WikiPage | null> {
    const file = this.pageFile(p)
    if (!(await exists(file))) return null
    return parsePage(p, await fs.readFile(file, 'utf8'))
  }

  async writePage(page: WikiPage): Promise<void> {
    const file = this.pageFile(page.path)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await writeAtomic(file, serializePage(page))
  }

  async deletePage(p: string): Promise<void> {
    await fs.rm(this.pageFile(p), { force: true })
  }

  async listPages(): Promise<WikiPage[]> {
    const out: WikiPage[] = []
    const walk = async (dir: string) => {
      for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name)
        if (ent.isDirectory()) await walk(full)
        else if (ent.name.endsWith('.md')) {
          const rel = path.relative(this.wikiDir, full).split(path.sep).join('/')
          if (GENERATED.has(rel)) continue
          const page = parsePage(rel, await fs.readFile(full, 'utf8'))
          if (page) out.push(page)
        }
      }
    }
    await walk(this.wikiDir)
    return out.sort((a, b) => a.path.localeCompare(b.path))
  }

  // ---------- verziók és változásnapló ----------
  versionFile(p: string, version: number): string {
    return path.join(this.versionsDir, `${p.replace(/\//g, '__')}@v${version}.md`)
  }

  async snapshot(page: WikiPage): Promise<void> {
    await fs.writeFile(this.versionFile(page.path, page.fm.version), serializePage(page), 'utf8')
  }

  async readVersion(p: string, version: number): Promise<WikiPage | null> {
    const file = this.versionFile(p, version)
    if (!(await exists(file))) {
      const current = await this.readPage(p)
      return current && current.fm.version === version ? current : null
    }
    return parsePage(p, await fs.readFile(file, 'utf8'))
  }

  async changes(): Promise<ChangeEntry[]> {
    const raw = await fs.readFile(this.changesFile, 'utf8')
    return raw.split('\n').filter(Boolean).map((l) => JSON.parse(l) as ChangeEntry)
  }

  async appendChange(entry: Omit<ChangeEntry, 'seq' | 'at'>): Promise<ChangeEntry> {
    const all = await this.changes()
    const full: ChangeEntry = { seq: (all.at(-1)?.seq ?? 0) + 1, at: new Date().toISOString(), ...entry }
    await fs.appendFile(this.changesFile, JSON.stringify(full) + '\n', 'utf8')
    return full
  }
}

export class UserError extends Error {}

export async function exists(file: string): Promise<boolean> {
  try { await fs.access(file); return true } catch { return false }
}

async function writeAtomic(file: string, content: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`
  await fs.writeFile(tmp, content, 'utf8')
  await fs.rename(tmp, file)
}

export function parsePage(p: string, raw: string): WikiPage | null {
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
