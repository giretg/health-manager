import { promises as fs } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { extractText, getDocumentProxy } from 'unpdf'
import { Vault, UserError, exists, type SourceEntry, type SourceKind } from './vault.js'

const PDF = new Set(['.pdf'])
const TEXT = new Set(['.txt', '.md'])
const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp'])
/** Ennél kevesebb kinyert karakter egy oldalon: valószínűleg szkennelt kép. */
export const LOW_TEXT_CHARS = 40

export type ImportResult = {
  imported: { id: string; fileName: string; pages: number; lowTextPages: number[] }[]
  duplicates: { fileName: string; id: string }[]
  skipped: { fileName: string; reason: string }[]
}

export async function importSources(vault: Vault, inputs: string[] = []): Promise<ImportResult> {
  const result: ImportResult = { imported: [], duplicates: [], skipped: [] }
  const fromDrop = inputs.length === 0
  const files = await collectFiles(fromDrop ? [vault.dropDir] : inputs, fromDrop ? vault.dropDir : null)
  const list = await vault.sources()
  for (const file of files) {
    const fileName = path.basename(file)
    const ext = path.extname(file).toLowerCase()
    const kind: SourceKind | null = PDF.has(ext) ? 'pdf' : TEXT.has(ext) ? 'text' : IMAGE.has(ext) ? 'image' : null
    if (!kind) { result.skipped.push({ fileName, reason: 'nem támogatott fájltípus (PDF, kép, txt, md)' }); continue }
    const bytes = await fs.readFile(file)
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex')
    const dup = list.find((s) => s.sha256 === sha256)
    if (dup) { result.duplicates.push({ fileName, id: dup.id }); await moveImported(vault, file, fromDrop); continue }
    const id = `src-${sha256.slice(0, 10)}`
    let pages: string[]
    try {
      pages = await extractPages(kind, bytes)
    } catch (err) {
      result.skipped.push({ fileName, reason: `nem olvasható: ${(err as Error).message}` })
      continue
    }
    const storedAs = `${id}-${safeName(fileName)}`
    await fs.copyFile(file, path.join(vault.sourcesDir, storedAs))
    await fs.writeFile(path.join(vault.textDir, `${id}.json`), JSON.stringify(pages), 'utf8')
    const lowTextPages = pages.flatMap((t, i) => (t.replace(/\s+/g, '').length < LOW_TEXT_CHARS ? [i + 1] : []))
    const entry: SourceEntry = {
      id, kind, fileName, storedAs, sha256, addedAt: new Date().toISOString(),
      pageCount: pages.length, lowTextPages, status: 'inbox', pagesWritten: [],
    }
    list.push(entry)
    result.imported.push({ id, fileName, pages: pages.length, lowTextPages })
    await moveImported(vault, file, fromDrop)
  }
  await vault.saveSources(list)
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
  await fs.writeFile(path.join(vault.sourcesDir, storedAs), body, 'utf8')
  await fs.writeFile(path.join(vault.textDir, `${id}.json`), JSON.stringify([body]), 'utf8')
  const entry: SourceEntry = {
    id, kind: 'human_note', fileName: storedAs, storedAs, sha256, addedAt: now.toISOString(),
    pageCount: 1, lowTextPages: [], status: 'inbox', pagesWritten: [], occasion,
  }
  const list = await vault.sources()
  list.push(entry)
  await vault.saveSources(list)
  return entry
}

async function extractPages(kind: SourceKind, bytes: Buffer): Promise<string[]> {
  if (kind === 'text') return [bytes.toString('utf8')]
  if (kind === 'image') return ['']
  const pdf = await getDocumentProxy(new Uint8Array(bytes))
  const { text } = await extractText(pdf, { mergePages: false })
  return (Array.isArray(text) ? text : [text]).map((t) => t.replace(/[ \t]+\n/g, '\n').trim())
}

async function collectFiles(inputs: string[], skipDir: string | null): Promise<string[]> {
  const out: string[] = []
  const walk = async (p: string) => {
    const resolved = path.resolve(p)
    if (!(await exists(resolved))) throw new UserError(`Nem található: ${p}`)
    const stat = await fs.stat(resolved)
    if (stat.isDirectory()) {
      for (const ent of await fs.readdir(resolved)) {
        if (ent.startsWith('.')) continue
        const child = path.join(resolved, ent)
        if (skipDir && child === path.join(skipDir, 'betoltve')) continue
        await walk(child)
      }
    } else out.push(resolved)
  }
  for (const input of inputs) await walk(input)
  return out.sort()
}

/** A Bedobó mappából betöltött fájl a Bedobo/betoltve alá kerül; máshonnan csak másolunk. */
async function moveImported(vault: Vault, file: string, fromDrop: boolean) {
  if (!fromDrop) return
  const done = path.join(vault.dropDir, 'betoltve')
  await fs.mkdir(done, { recursive: true })
  let target = path.join(done, path.basename(file))
  if (await exists(target)) target = path.join(done, `${Date.now()}-${path.basename(file)}`)
  await fs.rename(file, target)
}

function safeName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 80)
}
