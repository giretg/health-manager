import { promises as fs } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { extractText, getDocumentProxy } from 'unpdf'
import { Vault, UserError, DIRS, type SourceEntry, type SourceKind } from './vault.js'
import { listRecursive } from './storage.js'

const PDF = new Set(['.pdf'])
const TEXT = new Set(['.txt', '.md'])
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp'])
/** Ennél kevesebb kinyert karakter egy oldalon: valószínűleg szkennelt kép. */
export const LOW_TEXT_CHARS = 40
export const MAX_FILE_BYTES = 40 * 1024 * 1024

export type ImportItem = {
  name: string
  read: () => Promise<Buffer>
  /** Sikeres betöltés (vagy duplikátum) után: pl. a Bedobóból a betoltve/ alá helyezés. */
  done?: () => Promise<void>
  /** Ha nem tölthető be: a Bedobóból a nem-olvashato/ alá kerül, hogy ne számítson várakozónak. */
  failed?: () => Promise<void>
}

export type ImportResult = {
  imported: { id: string; fileName: string; pages: number; lowTextPages: number[] }[]
  duplicates: { fileName: string; id: string }[]
  skipped: { fileName: string; reason: string }[]
}

export function kindOf(name: string): SourceKind | null {
  const ext = path.extname(name).toLowerCase()
  return PDF.has(ext) ? 'pdf' : TEXT.has(ext) ? 'text' : IMAGE.has(ext) ? 'image' : null
}

/** A tár Bedobó mappájának fájljai; betöltés után a betoltve/, hiba esetén a nem-olvashato/ almappába kerülnek. */
export async function dropItems(vault: Vault): Promise<ImportItem[]> {
  const st = vault.storage
  const keys = (await listRecursive(st, DIRS.drop)).filter((k) => ![DIRS.dropDone, DIRS.dropFailed].some((d) => k.startsWith(`${d}/`)) && !path.basename(k).startsWith('.'))
  const moveTo = async (key: string, dir: string) => {
    let target = `${dir}/${path.basename(key)}`
    if (await st.exists(target)) target = `${dir}/${Date.now()}-${path.basename(key)}`
    await st.move(key, target)
  }
  return keys.map((key) => ({
    name: path.basename(key),
    read: async () => (await st.readBytes(key)) ?? Buffer.alloc(0),
    done: () => moveTo(key, DIRS.dropDone),
    failed: () => moveTo(key, DIRS.dropFailed),
  }))
}

/** Helyi fájlok vagy mappák (csak a helyi bővítményben); az eredetit nem mozgatjuk. */
export async function localItems(inputs: string[]): Promise<ImportItem[]> {
  const out: ImportItem[] = []
  const walk = async (p: string) => {
    const resolved = path.resolve(p)
    let stat
    try { stat = await fs.stat(resolved) } catch { throw new UserError(`Nem található: ${p}`) }
    if (stat.isDirectory()) {
      for (const ent of (await fs.readdir(resolved)).sort()) if (!ent.startsWith('.')) await walk(path.join(resolved, ent))
    } else out.push({ name: path.basename(resolved), read: () => fs.readFile(resolved) })
  }
  for (const input of inputs) await walk(input)
  return out
}

export async function importSources(vault: Vault, items: ImportItem[]): Promise<ImportResult> {
  const result: ImportResult = { imported: [], duplicates: [], skipped: [] }
  const list = await vault.sources()
  const skip = async (item: ImportItem, reason: string) => {
    result.skipped.push({ fileName: item.name, reason })
    await item.failed?.()
  }
  for (const item of items) {
    const fileName = item.name
    const kind = kindOf(fileName)
    if (!kind) { await skip(item, 'nem támogatott fájltípus (PDF, kép, txt, md)'); continue }
    const bytes = await item.read()
    if (bytes.length > MAX_FILE_BYTES) { await skip(item, 'túl nagy fájl (max. 40 MB)'); continue }
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    const dup = list.find((s) => s.sha256 === sha256)
    if (dup) { result.duplicates.push({ fileName, id: dup.id }); await item.done?.(); continue }
    const id = `src-${sha256.slice(0, 10)}`
    let pages: string[]
    try {
      pages = await extractPages(kind, bytes)
    } catch (err) {
      await skip(item, `nem olvasható: ${(err as Error).message}`)
      continue
    }
    const storedAs = `${id}-${safeName(fileName)}`
    await vault.storage.writeBytes(`${DIRS.sources}/${storedAs}`, bytes)
    await vault.writeSourceText(id, pages)
    const lowTextPages = kind === 'pdf' ? pages.flatMap((t, i) => (t.replace(/\s+/g, '').length < LOW_TEXT_CHARS ? [i + 1] : [])) : []
    const entry: SourceEntry = {
      id, kind, fileName, storedAs, sha256, addedAt: new Date().toISOString(),
      pageCount: pages.length, lowTextPages, status: 'inbox', pagesWritten: [],
    }
    list.push(entry)
    await vault.saveSources(list)
    result.imported.push({ id, fileName, pages: pages.length, lowTextPages })
    await item.done?.()
  }
  return result
}

/** A felhasználó élőben közölt ténye vagy javítása forrásként (human_note). */
export async function addNote(vault: Vault, text: string, occasion: string): Promise<SourceEntry> {
  if (!text.trim()) throw new UserError('Üres feljegyzés.')
  const now = new Date()
  const body = `# Felhasználói feljegyzés\n\nAlkalom: ${occasion}\nRögzítve: ${now.toISOString()}\n\n${text.trim()}\n`
  const sha256 = crypto.createHash('sha256').update(body).digest('hex')
  const id = `note-${sha256.slice(0, 10)}`
  const storedAs = `${id}.md`
  await vault.storage.writeText(`${DIRS.sources}/${storedAs}`, body)
  await vault.writeSourceText(id, [body])
  const entry: SourceEntry = {
    id, kind: 'human_note', fileName: storedAs, storedAs, sha256, addedAt: now.toISOString(),
    pageCount: 1, lowTextPages: [], status: 'inbox', pagesWritten: [], occasion,
  }
  const list = await vault.sources()
  list.push(entry)
  await vault.saveSources(list)
  return entry
}

export async function extractPages(kind: SourceKind, bytes: Buffer): Promise<string[]> {
  if (kind === 'text') return [bytes.toString('utf8')]
  if (kind === 'image') return ['']
  // Csak a hibákat írja ki: a javítható PDF-ek figyelmeztetései a stderr-en hibának látszanának.
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 })
  const { text } = await extractText(pdf, { mergePages: false })
  return (Array.isArray(text) ? text : [text]).map((t) => t.replace(/[ \t]+\n/g, '\n').trim())
}

function safeName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80)
}
