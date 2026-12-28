import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { Vault, UserError, DIRS } from './vault.js'
import { FolderStorage } from './storage.js'
import { addNote, dropItems, importSources, localItems } from './sources.js'
import { exportHtml, lint, listChanges, movePages, readPage, regenerate, revert, search, writePages, type MoveInput, type WriteInput } from './wiki.js'
import { findCandidates, interview, queue, saveInterview, standingInstruction, status, type TopicStatus } from './journey.js'
import { measurements } from './measurements.js'
import { buildViewer, refreshViewer, saveViewerSettings, type ViewerSettings } from './viewer.js'
import { VERSION } from './version.js'

/**
 * Az EXAI Egészség asszisztens motorja parancssorból. A plugin skilljei hívják a wiki
 * mappán, hálózatot nem használ. Minden kimenet JSON vagy Markdown, a hiba a stderr-re megy.
 */
const HELP = `motor.mjs ${VERSION} --dir <wiki mappa> <parancs>
  version                          a motor verziója (--dir nélkül is)
  init                             a mappaszerkezet létrehozása
  status                           hol tart a felhasználó, mi a következő lépés
  candidates <mappa...>            leletnek látszó PDF-ek keresése (csak útvonal, típus, dátum)
  import [--likely] [útvonal...]   betöltés; útvonal nélkül a Bedobo mappa; --likely: a mappákból csak a leletnek látszók
  queue [--limit n]                a feldolgozás sorrendje
  read <forrás-id> [--from n]      egy forrás szövege oldalanként
  sources [--status s]             források listája
  page <útvonal> [--version n]     wikioldal olvasása
  write                            wikioldalak írása (JSON a stdin-en vagy --input fájlban)
  move                             oldalak áthelyezése, a hivatkozásokkal együtt (JSON: moves: [{from, to}], logEntry)
  note                             a felhasználó által mondott tény rögzítése (JSON: text, occasion)
  interview                        az intake interjú témakörei és állapota
  interview-save                   egy témakör mentése (JSON: topic, status, answers)
  standing-instruction             a felhasználónak bemásolásra ajánlott állandó utasítás (kiadása után a status nem kéri újra)
  measurements                     laborértékek idősorai a labs/ oldalakról
  search <szavak>                  keresés
  lint                             ellenőrzés
  changes [--limit n]              változásnapló
  revert <sorszám> --reason <szöveg>
  reprocess <forrás-id> --reason <szöveg>
  export <oldal...> --title <cím>  nyomtatható HTML
  viewer                           a wiki nézegető újbóli elkészítése (magától is frissül: status, write, move, revert)
  viewer-settings                  a felhasználó döntése az artifactról (JSON: artifact, hide, url, asked)`

const MAX_CHARS = 40_000
const print = (v: unknown) => process.stdout.write((typeof v === 'string' ? v : JSON.stringify(v, null, 1)) + '\n')

function int(v: string | undefined, name: string): number | undefined {
  if (v === undefined) return undefined
  if (!/^\d+$/.test(v) || Number(v) < 1) throw new UserError(`A(z) ${name} pozitív egész szám legyen.`)
  return Number(v)
}

async function main() {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' }, input: { type: 'string' }, limit: { type: 'string' }, from: { type: 'string' }, version: { type: 'string' },
      status: { type: 'string' }, reason: { type: 'string' }, title: { type: 'string' }, likely: { type: 'boolean' }, help: { type: 'boolean' },
    },
  })
  const [cmd, ...args] = positionals
  if (cmd === 'version') return print(VERSION)
  if (o.help || !cmd) return print(HELP)
  if (!o.dir) throw new UserError('Hiányzik a --dir (a wiki mappa útvonala).')
  const vault = new Vault(new FolderStorage(path.resolve(o.dir)))
  // Elgépelt útvonalnál ne jöjjön létre csendben egy második, üres wiki.
  if (cmd !== 'init' && !(await vault.storage.exists(DIRS.meta))) throw new UserError(`Ebben a mappában még nincs wiki: ${vault.root}. Új wikihez: init.`)
  await vault.init()

  const input = <T>(): T => {
    try { return JSON.parse(readFileSync(o.input ?? 0, 'utf8')) as T } catch (e) { throw new UserError(`A bemenet nem érvényes JSON: ${(e as Error).message}`) }
  }
  const need = (i: number, name: string) => { if (!args[i]) throw new UserError(`Hiányzó paraméter: ${name}`); return args[i] }
  const reason = () => { if (!o.reason?.trim()) throw new UserError('Hiányzik a --reason.'); return o.reason }

  switch (cmd) {
    case 'init': await regenerate(vault); return print(await status(vault))
    case 'status': return print(await status(vault))
    case 'candidates': {
      need(0, 'mappa')
      const all = await findCandidates(vault, args)
      const fresh = all.filter((c) => !c.alreadyImported)
      return print({
        pdfs: all.length, alreadyImported: all.length - fresh.length,
        likely: fresh.filter((c) => c.likely), uncertain: fresh.filter((c) => !c.likely && c.note), otherPdfs: fresh.filter((c) => !c.likely && !c.note).length,
      })
    }
    case 'import': {
      const items = !args.length ? await dropItems(vault)
        : await localItems(o.likely ? (await findCandidates(vault, args)).filter((c) => c.likely && !c.alreadyImported).map((c) => c.path) : args)
      const res = await importSources(vault, items)
      await regenerate(vault)
      return print({ ...res, imported: res.imported.length, duplicates: res.duplicates.length, scanned: res.imported.filter((i) => i.lowTextPages.length), status: await status(vault) })
    }
    case 'queue': {
      const q = await queue(vault)
      return print({ pending: q.length, items: q.slice(0, int(o.limit, 'limit') ?? 10) })
    }
    case 'read': return print(await readSource(vault, need(0, 'forrás-id'), int(o.from, 'from') ?? 1))
    case 'sources': return print((await vault.sources()).filter((s) => !o.status || s.status === o.status).map(({ sha256: _h, ...s }) => s))
    case 'page': return print(await readPage(vault, need(0, 'útvonal'), int(o.version, 'version')))
    case 'write': return print({ ...(await writePages(vault, input<WriteInput>())), viewer: await refreshViewer(vault) })
    case 'move': {
      const { moved, linksUpdated } = await movePages(vault, input<MoveInput>())
      return print({ moved: moved.map((c) => ({ seq: c.seq, from: c.movedFrom, to: c.path })), linksUpdated, viewer: await refreshViewer(vault) })
    }
    case 'note': {
      const n = input<{ text: string; occasion: string }>()
      if (!n.text?.trim() || !n.occasion?.trim()) throw new UserError('A note bemenete: {"text": "...", "occasion": "..."}')
      const e = await addNote(vault, n.text, n.occasion)
      return print({ sourceId: e.id, hint: 'Építsd be write-tal, sourceId és final:true megadásával.' })
    }
    case 'interview': return print(await interview(vault))
    case 'interview-save': return print(await saveInterview(vault, input<{ topic: string; status: TopicStatus; answers?: string }>()))
    case 'standing-instruction': return print(await standingInstruction(vault))
    case 'measurements': return print(await measurements(vault))
    case 'search': return print(await search(vault, args.join(' '), int(o.limit, 'limit')))
    case 'lint': return print(await lint(vault))
    case 'changes': return print(await listChanges(vault, { limit: int(o.limit, 'limit') }))
    case 'revert': return print({ ...(await revert(vault, int(need(0, 'sorszám'), 'sorszám')!, reason())), viewer: await refreshViewer(vault) })
    case 'reprocess': {
      const s = await vault.updateSource(need(0, 'forrás-id'), { status: 'reprocess', reprocessReason: reason() })
      return print({ id: s.id, status: s.status, existingPages: s.pagesWritten, viewer: await refreshViewer(vault) })
    }
    case 'export': {
      need(0, 'oldal')
      return print(await exportHtml(vault, args, o.title ?? 'Összefoglaló'))
    }
    case 'viewer': await buildViewer(vault); return print(await refreshViewer(vault))
    case 'viewer-settings': await saveViewerSettings(vault, input<ViewerSettings>()); return print(await refreshViewer(vault))
    default: throw new UserError(`Ismeretlen parancs: ${cmd}\n${HELP}`)
  }
}

async function readSource(vault: Vault, id: string, from: number): Promise<string> {
  const src = await vault.source(id)
  if (!src) throw new UserError(`Nincs ilyen forrás: ${id}`)
  const file = `${DIRS.sources}/${src.storedAs}`
  if (src.status === 'inbox') await vault.updateSource(id, { status: 'processing' })
  if (src.kind === 'image') return `# ${src.fileName} (${id})\nKép: nyisd meg magát a fájlt, és olvasd le: ${file}`
  const pages = await vault.sourceText(id)
  let out = `# ${src.fileName} (${id}), ${src.pageCount} oldal\n`
  let used = 0
  let i = from - 1
  for (; i < pages.length; i++) {
    const chunk = `\n--- ${i + 1}. oldal ---\n${pages[i] || '(nincs kinyerhető szöveg)'}\n`
    if (used && used + chunk.length > MAX_CHARS) break
    out += chunk
    used += chunk.length
  }
  const low = src.lowTextPages.filter((p) => p >= from && p <= i)
  if (low.length) out += `\n⚠️ Szkennelt oldalak: ${low.join(', ')}. Ne találgass: nyisd meg az eredeti fájlt, és nézd meg képként: ${file}\n`
  return out + (i < pages.length ? `\nnextPage: ${i + 1} (folytasd: --from ${i + 1})` : '\nA forrás végére értél.')
}

main().catch((err) => {
  process.stderr.write(`${err instanceof UserError ? err.message : `Váratlan hiba: ${(err as Error).stack}`}\n`)
  process.exitCode = 1
})
