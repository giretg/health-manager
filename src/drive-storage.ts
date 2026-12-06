import { type Storage, type Entry, normalizePath } from './storage.js'

const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER = 'application/vnd.google-apps.folder'

type Node = { id: string; isDir: boolean }
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export class DriveError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

/**
 * A wiki-tár a felhasználó Google Drive-jában, egy „Egészség-wiki” mappában.
 * Csak a drive.file jogosultsággal dolgozik: az app a saját maga által létrehozott
 * fájlokat (és a felhasználó által kiválasztottakat) látja. Egy példány egy kérés
 * idejére él, és addig gyorsítótárazza a mappák azonosítóit és a beolvasott fájlokat.
 */
export class DriveStorage implements Storage {
  private nodes = new Map<string, Node>()
  private content = new Map<string, Buffer>()
  private rootPromise: Promise<string> | null = null

  constructor(
    private readonly getToken: () => Promise<string>,
    private readonly opts: { rootName?: string; fetch?: FetchLike } = {},
  ) {}

  get location() { return `Google Drive: ${this.rootName}` }
  private get rootName() { return this.opts.rootName ?? 'Egészség-wiki' }

  private async call(url: string, init: RequestInit = {}): Promise<Response> {
    const token = await this.getToken()
    const res = await (this.opts.fetch ?? fetch)(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new DriveError(`Google Drive hiba (${res.status}): ${body.slice(0, 300)}`, res.status)
    }
    return res
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    return (await (await this.call(url, init)).json()) as T
  }

  /** A gyökérmappát az appProperties jelöli, így átnevezés után is megtaláljuk. */
  rootId(): Promise<string> {
    this.rootPromise ??= (async () => {
      const q = `appProperties has { key='healthwiki' and value='root' } and mimeType='${FOLDER}' and trashed=false`
      const found = await this.json<{ files: { id: string }[] }>(`${API}/files?${new URLSearchParams({ q, fields: 'files(id)', spaces: 'drive', pageSize: '10' })}`)
      if (found.files[0]) return found.files[0].id
      const created = await this.json<{ id: string }>(`${API}/files?fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: this.rootName, mimeType: FOLDER, appProperties: { healthwiki: 'root' } }),
      })
      return created.id
    })()
    this.rootPromise.catch(() => { this.rootPromise = null })
    return this.rootPromise
  }

  private async children(parentId: string): Promise<{ id: string; name: string; mimeType: string }[]> {
    const out: { id: string; name: string; mimeType: string }[] = []
    let pageToken: string | undefined
    do {
      const params = new URLSearchParams({ q: `'${parentId}' in parents and trashed=false`, fields: 'nextPageToken,files(id,name,mimeType)', pageSize: '1000', spaces: 'drive' })
      if (pageToken) params.set('pageToken', pageToken)
      const page = await this.json<{ files: { id: string; name: string; mimeType: string }[]; nextPageToken?: string }>(`${API}/files?${params}`)
      out.push(...page.files)
      pageToken = page.nextPageToken
    } while (pageToken)
    return out
  }

  private async findChild(parentId: string, name: string): Promise<Node | null> {
    const q = `'${parentId}' in parents and name='${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and trashed=false`
    const res = await this.json<{ files: { id: string; mimeType: string }[] }>(`${API}/files?${new URLSearchParams({ q, fields: 'files(id,mimeType)', spaces: 'drive' })}`)
    const f = res.files[0]
    return f ? { id: f.id, isDir: f.mimeType === FOLDER } : null
  }

  private async resolve(p: string, createDirs = false): Promise<Node | null> {
    const key = normalizePath(p)
    if (!key) return { id: await this.rootId(), isDir: true }
    const cached = this.nodes.get(key)
    if (cached) return cached
    const idx = key.lastIndexOf('/')
    const parentKey = idx < 0 ? '' : key.slice(0, idx)
    const name = key.slice(idx + 1)
    const parent = await this.resolve(parentKey, createDirs)
    if (!parent) return null
    let node = await this.findChild(parent.id, name)
    if (!node && createDirs) {
      const created = await this.json<{ id: string }>(`${API}/files?fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER, parents: [parent.id] }),
      })
      node = { id: created.id, isDir: true }
    }
    if (node) this.nodes.set(key, node)
    return node
  }

  async readBytes(p: string): Promise<Buffer | null> {
    const key = normalizePath(p)
    const hit = this.content.get(key)
    if (hit) return hit
    const node = await this.resolve(key)
    if (!node || node.isDir) return null
    const data = Buffer.from(await (await this.call(`${API}/files/${node.id}?alt=media`)).arrayBuffer())
    this.content.set(key, data)
    return data
  }

  async readText(p: string) { return (await this.readBytes(p))?.toString('utf8') ?? null }

  async writeBytes(p: string, data: Buffer): Promise<void> {
    const key = normalizePath(p)
    const idx = key.lastIndexOf('/')
    const parent = await this.resolve(idx < 0 ? '' : key.slice(0, idx), true)
    const name = key.slice(idx + 1)
    const existing = this.nodes.get(key) ?? (await this.findChild(parent!.id, name))
    if (existing) {
      await this.call(`${UPLOAD}/files/${existing.id}?uploadType=media&fields=id`, { method: 'PATCH', headers: { 'Content-Type': mimeFor(name) }, body: new Uint8Array(data) })
      this.nodes.set(key, existing)
    } else {
      const boundary = `hw${Math.random().toString(36).slice(2)}`
      const meta = JSON.stringify({ name, parents: [parent!.id], mimeType: mimeFor(name) })
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${mimeFor(name)}\r\n\r\n`),
        data,
        Buffer.from(`\r\n--${boundary}--`),
      ])
      const created = await this.json<{ id: string }>(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
        method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: new Uint8Array(body),
      })
      this.nodes.set(key, { id: created.id, isDir: false })
    }
    this.content.set(key, Buffer.from(data))
  }

  async writeText(p: string, data: string) { await this.writeBytes(p, Buffer.from(data, 'utf8')) }

  async appendText(p: string, data: string) {
    await this.writeText(p, ((await this.readText(p)) ?? '') + data)
  }

  async exists(p: string) { return (await this.resolve(p)) !== null }

  async list(dir: string): Promise<Entry[]> {
    const key = normalizePath(dir)
    const node = await this.resolve(key)
    if (!node || !node.isDir) return []
    const kids = await this.children(node.id)
    const out: Entry[] = []
    const seen = new Set<string>()
    for (const k of kids) {
      if (seen.has(k.name)) continue // azonos nevű Drive-fájlokból az elsőt látjuk
      seen.add(k.name)
      const isDir = k.mimeType === FOLDER
      this.nodes.set(key ? `${key}/${k.name}` : k.name, { id: k.id, isDir })
      out.push({ name: k.name, isDir })
    }
    return out
  }

  /** Törlés helyett kukába tesz, így a felhasználó a Drive-ban 30 napig visszaállíthatja. */
  async remove(p: string) {
    const key = normalizePath(p)
    const node = await this.resolve(key)
    if (!node) return
    await this.call(`${API}/files/${node.id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) })
    this.nodes.delete(key)
    this.content.delete(key)
  }

  async move(from: string, to: string) {
    const src = normalizePath(from), dst = normalizePath(to)
    const node = await this.resolve(src)
    if (!node) throw new Error(`Nem található: ${from}`)
    const oldParent = await this.resolve(src.includes('/') ? src.slice(0, src.lastIndexOf('/')) : '')
    const newParent = await this.resolve(dst.includes('/') ? dst.slice(0, dst.lastIndexOf('/')) : '', true)
    const params = new URLSearchParams({ fields: 'id' })
    if (oldParent!.id !== newParent!.id) { params.set('addParents', newParent!.id); params.set('removeParents', oldParent!.id) }
    await this.call(`${API}/files/${node.id}?${params}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: dst.slice(dst.lastIndexOf('/') + 1) }) })
    this.nodes.delete(src)
    this.nodes.set(dst, node)
    const c = this.content.get(src)
    this.content.delete(src)
    if (c) this.content.set(dst, c)
  }

  async mkdirp(dir: string) { await this.resolve(dir, true) }

  async linkFor(p: string) {
    const node = await this.resolve(p)
    return node ? `https://drive.google.com/file/d/${node.id}/view` : ''
  }

  /** A felhasználó által a Google Pickerrel kiválasztott fájl (drive.file alatt ezután olvasható). */
  async readPicked(fileId: string): Promise<{ name: string; data: Buffer }> {
    const meta = await this.json<{ name: string }>(`${API}/files/${encodeURIComponent(fileId)}?fields=name`)
    const data = Buffer.from(await (await this.call(`${API}/files/${encodeURIComponent(fileId)}?alt=media`)).arrayBuffer())
    return { name: meta.name, data }
  }
}

function mimeFor(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return ({ md: 'text/markdown', json: 'application/json', jsonl: 'application/x-ndjson', txt: 'text/plain', html: 'text/html', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' } as Record<string, string>)[ext] ?? 'application/octet-stream'
}
