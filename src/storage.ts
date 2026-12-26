import { promises as fs } from 'node:fs'
import path from 'node:path'

/**
 * A wiki-tár tárolója. Az útvonalak perjeles, gyökérhez viszonyított útvonalak
 * (pl. "wiki/labs/hba1c.md"). Két megvalósítás: helyi mappa (FsStorage) és a
 * felhasználó Google Drive-ja (DriveStorage); a tesztekhez memóriabeli (MemoryStorage).
 */
export type Entry = { name: string; isDir: boolean }

export interface Storage {
  /** Ember számára érthető hely (mappa vagy Drive-mappa neve). */
  readonly location: string
  readBytes(p: string): Promise<Buffer | null>
  readText(p: string): Promise<string | null>
  writeBytes(p: string, data: Buffer): Promise<void>
  writeText(p: string, data: string): Promise<void>
  appendText(p: string, data: string): Promise<void>
  exists(p: string): Promise<boolean>
  list(dir: string): Promise<Entry[]>
  remove(p: string): Promise<void>
  move(from: string, to: string): Promise<void>
  mkdirp(dir: string): Promise<void>
  /** Megnyitható hivatkozás egy fájlra (Drive-on webes link, helyben elérési út). */
  linkFor(p: string): Promise<string>
}

export function normalizePath(p: string): string {
  const parts: string[] = []
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') throw new Error(`Érvénytelen útvonal: ${p}`)
    parts.push(seg)
  }
  return parts.join('/')
}

export async function listRecursive(storage: Storage, dir: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (d: string) => {
    for (const e of await storage.list(d)) {
      const child = d ? `${d}/${e.name}` : e.name
      if (e.isDir) await walk(child)
      else out.push(child)
    }
  }
  await walk(normalizePath(dir))
  return out.sort()
}

export class FsStorage implements Storage {
  constructor(readonly root: string) {}
  get location() { return this.root }

  private abs(p: string): string {
    const rel = normalizePath(p)
    return rel ? path.join(this.root, ...rel.split('/')) : this.root
  }

  async readBytes(p: string) {
    try { return await fs.readFile(this.abs(p)) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e }
  }
  async readText(p: string) { return (await this.readBytes(p))?.toString('utf8') ?? null }
  async writeBytes(p: string, data: Buffer) {
    const file = this.abs(p)
    await fs.mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await fs.writeFile(tmp, data)
    await fs.rename(tmp, file)
  }
  async writeText(p: string, data: string) { await this.writeBytes(p, Buffer.from(data, 'utf8')) }
  async appendText(p: string, data: string) {
    const file = this.abs(p)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.appendFile(file, data, 'utf8')
  }
  async exists(p: string) { try { await fs.access(this.abs(p)); return true } catch { return false } }
  async list(dir: string) {
    try {
      const ents = await fs.readdir(this.abs(dir), { withFileTypes: true })
      return ents.filter((e) => !e.name.endsWith('.tmp')).map((e) => ({ name: e.name, isDir: e.isDirectory() }))
    } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e }
  }
  async remove(p: string) { await fs.rm(this.abs(p), { force: true }) }
  async move(from: string, to: string) {
    await fs.mkdir(path.dirname(this.abs(to)), { recursive: true })
    await fs.rename(this.abs(from), this.abs(to))
  }
  async mkdirp(dir: string) { await fs.mkdir(this.abs(dir), { recursive: true }) }
  async linkFor(p: string) { return this.abs(p) }
}

/**
 * A Claude által csatolt mappákhoz. Ott a törlés alapból tiltott (EPERM), és emiatt a
 * fájlcsere is elakadhat: ilyenkor helyben írunk, törlés helyett pedig a kukába mozgatunk.
 */
export class FolderStorage extends FsStorage {
  private static readonly TMP = '.healthwiki/atmeneti.tmp'

  async writeBytes(p: string, data: Buffer) {
    const file = path.join(this.root, ...normalizePath(p).split('/'))
    const tmp = path.join(this.root, ...FolderStorage.TMP.split('/'))
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.mkdir(path.dirname(tmp), { recursive: true })
    await fs.writeFile(tmp, data)
    try { await fs.rename(tmp, file) } catch (e) {
      if (!denied(e)) throw e
      await fs.writeFile(file, data)
    }
  }
  async remove(p: string) {
    try { await super.remove(p) } catch (e) {
      if (!denied(e)) throw e
      await this.move(p, `.healthwiki/kuka/${Date.now()}-${path.basename(p)}`)
    }
  }
}

const denied = (e: unknown) => ['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')

export class MemoryStorage implements Storage {
  readonly files = new Map<string, Buffer>()
  readonly dirs = new Set<string>([''])
  location = 'memória'

  private touchDirs(p: string) {
    const parts = p.split('/')
    for (let i = 1; i < parts.length; i++) this.dirs.add(parts.slice(0, i).join('/'))
  }
  async readBytes(p: string) { return this.files.get(normalizePath(p)) ?? null }
  async readText(p: string) { return (await this.readBytes(p))?.toString('utf8') ?? null }
  async writeBytes(p: string, data: Buffer) { const k = normalizePath(p); this.touchDirs(k); this.files.set(k, Buffer.from(data)) }
  async writeText(p: string, data: string) { await this.writeBytes(p, Buffer.from(data, 'utf8')) }
  async appendText(p: string, data: string) { await this.writeText(p, ((await this.readText(p)) ?? '') + data) }
  async exists(p: string) { const k = normalizePath(p); return this.files.has(k) || this.dirs.has(k) }
  async list(dir: string) {
    const d = normalizePath(dir)
    const prefix = d ? `${d}/` : ''
    const out = new Map<string, boolean>()
    for (const k of [...this.files.keys(), ...this.dirs]) {
      if (!k.startsWith(prefix) || k === d) continue
      const rest = k.slice(prefix.length)
      if (!rest) continue
      const [name, ...more] = rest.split('/')
      out.set(name, (out.get(name) ?? false) || more.length > 0 || this.dirs.has(prefix + name))
    }
    return [...out].map(([name, isDir]) => ({ name, isDir }))
  }
  async remove(p: string) { this.files.delete(normalizePath(p)) }
  async move(from: string, to: string) {
    const data = this.files.get(normalizePath(from))
    if (!data) throw new Error(`Nem található: ${from}`)
    this.files.delete(normalizePath(from))
    await this.writeBytes(to, data)
  }
  async mkdirp(dir: string) { const k = normalizePath(dir); this.touchDirs(`${k}/x`); this.dirs.add(k) }
  async linkFor(p: string) { return `memory:${normalizePath(p)}` }
}
