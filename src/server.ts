import path from 'node:path'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { Vault, UserError, DIRS } from './vault.js'
import { importSources, addNote, dropItems, localItems, LOW_TEXT_CHARS } from './sources.js'
import { writePages, readPage, search, listChanges, revert, lint, coverage, exportHtml, regenerate } from './wiki.js'
import { SERVER_INSTRUCTIONS, PROMPTS } from './templates.js'

export const VERSION = '0.1.1'
const MAX_CHARS_PER_READ = 40_000

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
const text = (value: unknown): { content: Content[] } => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
})

const sourceRef = z.object({
  id: z.string().describe('Forrás azonosító (src-… vagy note-…)'),
  page: z.number().int().positive().optional().describe('Oldalszám az eredeti dokumentumban'),
  section: z.string().optional(),
})

const pageInput = z.object({
  path: z.string().describe('Pl. labs/hba1c.md, sources/2024-03-01-szent-janos-labor.md'),
  mode: z.enum(['upsert', 'appendToSection', 'replaceSection', 'replaceText']).optional().describe('Alapból upsert (új oldal vagy teljes felülírás baseVersion-nel)'),
  baseVersion: z.number().int().optional().describe('A módosított oldal jelenlegi verziója (upsert-nél létező oldalon kötelező)'),
  type: z.string().optional().describe('source | lab | condition | medication | provider | analysis | timeline | overview'),
  title: z.string().optional(),
  summary: z.string().optional().describe('Egy sor; a köznapi név is szerepeljen (pl. HbA1c, „cukor hosszútávú”)'),
  sources: z.array(sourceRef).optional().describe('Hivatkozott források; patch módban hozzáadódnak a meglévőkhöz'),
  source_date: z.string().optional().describe('Forrásoldalon kötelező: ÉÉÉÉ-HH-NN vagy unknown'),
  body: z.string().optional().describe('Markdown törzs frontmatter nélkül (upsert)'),
  section: z.string().optional().describe('Szakaszcím appendToSection / replaceSection / replaceText módhoz'),
  content: z.string().optional().describe('A szakaszba írandó szöveg'),
  find: z.string().optional(),
  replace: z.string().optional(),
  expectedCount: z.number().int().positive().optional(),
})

export type ServerOptions = {
  /** local: helyi bővítmény (helyi útvonalak is betölthetők); remote: felhős szerver a felhasználó Drive-jával. */
  mode?: 'local' | 'remote'
  /** A felhős változat feltöltő oldala (a felhasználó ide tölti fel a leleteit). */
  uploadUrl?: string
}

export async function createServer(vault: Vault, opts: ServerOptions = {}): Promise<McpServer> {
  const remote = opts.mode === 'remote'
  const dropHint = remote
    ? `Új leletek feltöltése: ${opts.uploadUrl ?? 'a szerver /feltoltes oldalán'} (a Drive „Egészség-wiki/Bedobo” mappájába kerülnek).`
    : `Új leletek: másold őket ide: ${path.join(vault.root, DIRS.drop)}`
  // A tár előkészítése nem akadályozhatja az indulást: hiba esetén minden eszközhívás
  // újrapróbálja, és érthető hibát ad vissza (pl. nem írható mappa, lejárt Google-belépés).
  let ready = false
  const ensureReady = async () => {
    if (ready) return
    try {
      await vault.init()
      if (!(await vault.storage.exists(`${DIRS.wiki}/index.md`))) await regenerate(vault)
      ready = true
    } catch (err) {
      const msg = (err as Error).message
      if (/\(401\)|invalid_grant/.test(msg)) throw new UserError('A Google-belépés lejárt vagy visszavonták. Csatlakoztasd újra az Egészség-wiki connectort a Claude beállításaiban.')
      throw new UserError(`A wiki tár (${vault.root}) nem hozható létre vagy nem írható: ${msg}`)
    }
  }
  if (!remote) {
    await ensureReady().then(() => regenerate(vault)).catch((err) => process.stderr.write(`${(err as Error).message}\n`))
  }

  /** A hibát az AI-nak szövegként adjuk vissza (isError), hogy javítani tudja a hívást. */
  function safe<A>(fn: (args: A) => Promise<{ content: Content[] }>) {
    return async (args: A) => {
      try {
        await ensureReady()
        return await fn(args)
      } catch (err) {
        const raw = (err as Error).message
        const msg = err instanceof UserError ? raw
          : /\(401\)|invalid_grant/.test(raw) ? 'A Google-belépés lejárt vagy visszavonták. Csatlakoztasd újra az Egészség-wiki connectort a Claude beállításaiban.'
          : `Váratlan hiba: ${raw}`
        return { content: [{ type: 'text' as const, text: msg }], isError: true }
      }
    }
  }

  const server = new McpServer({ name: 'egeszseg-wiki', version: VERSION }, { instructions: SERVER_INSTRUCTIONS })

  server.registerTool('wiki_status', {
    title: 'Állapot',
    description: 'A wiki állapota: hol van a mappa, hány forrás és oldal van, mennyi a feldolgozatlan lelet. Munka elején hívd.',
    inputSchema: {},
  }, safe(async () => {
    const sources = await vault.sources()
    const pages = await vault.listPages()
    const drop = (await vault.storage.list(DIRS.drop)).filter((e) => !e.isDir && !e.name.startsWith('.'))
    return text({
      folder: vault.root, howToAddDocuments: dropHint, filesWaitingInDropFolder: drop.length,
      coverage: coverage(sources, pages.length),
      next: drop.length ? 'Új fájlok vannak a Bedobó mappában: source_import' : sources.some((s) => s.status !== 'done') ? 'Feldolgozatlan források: wiki-epites munkafolyamat' : 'Minden forrás feldolgozva.',
    })
  }))

  server.registerTool('source_import', {
    title: 'Dokumentumok betöltése',
    description: 'Betölti a leleteket (PDF, kép, txt, md). Paraméter nélkül a Bedobó mappát olvassa be; megadhatók fájlok vagy mappák is. Az eredeti fájl változatlanul a sources/ mappába kerül, az azonos tartalmú fájl nem kerül be kétszer.',
    inputSchema: { paths: z.array(z.string()).optional().describe('Fájlok vagy mappák teljes útvonala; üresen a Bedobó mappa') },
  }, safe(async ({ paths }: { paths?: string[] }) => {
    if (remote && paths?.length) throw new UserError(`A felhős változat nem lát helyi fájlokat. ${dropHint}`)
    const items = paths?.length ? await localItems(paths) : await dropItems(vault)
    if (!items.length) return text({ imported: [], message: `A Bedobó mappa üres. ${dropHint}` })
    const result = await importSources(vault, items)
    await regenerate(vault)
    return text(result)
  }))

  server.registerTool('source_list', {
    title: 'Források listája',
    description: 'A betöltött források (leletek, feljegyzések) állapottal: inbox (feldolgozatlan), processing, done, reprocess.',
    inputSchema: { status: z.enum(['inbox', 'processing', 'done', 'reprocess']).optional() },
  }, safe(async ({ status }: { status?: string }) => {
    const list = (await vault.sources()).filter((s) => !status || s.status === status)
    return text(list.map(({ sha256: _sha, storedAs: _s, ...rest }) => rest))
  }))

  server.registerTool('source_read', {
    title: 'Forrás olvasása',
    description: 'Egy forrás szövege oldalanként, oldalszámmal. Hosszú dokumentumnál nextPage-dzsel folytasd, amíg van; részben olvasott forrást ne zárj le. Képforrásnál a képet adja vissza.',
    inputSchema: {
      id: z.string(),
      fromPage: z.number().int().positive().optional().describe('Melyik oldaltól (1-től)'),
    },
  }, safe(async ({ id, fromPage }: { id: string; fromPage?: number }) => {
    const src = await vault.source(id)
    if (!src) throw new UserError(`Nincs ilyen forrás: ${id}`)
    if (src.kind === 'image') {
      const data = ((await vault.storage.readBytes(`${DIRS.sources}/${src.storedAs}`)) ?? Buffer.alloc(0)).toString('base64')
      const ext = path.extname(src.storedAs).toLowerCase()
      const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
      return { content: [
        { type: 'text', text: `Képforrás: ${src.fileName} (${id}). Olvasd le pontosan; bizonytalan értéknél ⚠️. Hivatkozás: {id: "${id}", page: 1}.` },
        { type: 'image', data, mimeType },
      ] }
    }
    const pages = await vault.sourceText(id)
    let i = (fromPage ?? 1) - 1
    let out = `# ${src.fileName} (${id}), ${src.pageCount} oldal\n`
    let used = 0
    while (i < pages.length) {
      const chunk = `\n--- ${i + 1}. oldal ---\n${pages[i] || '(nincs kinyerhető szöveg)'}\n`
      if (used > 0 && used + chunk.length > MAX_CHARS_PER_READ) break
      out += chunk
      used += chunk.length
      i++
    }
    const low = src.lowTextPages.filter((p) => p >= (fromPage ?? 1) && p <= i)
    if (low.length) out += `\n⚠️ Gyenge szövegű oldalak (valószínűleg szkennelt kép, < ${LOW_TEXT_CHARS} karakter): ${low.join(', ')}. Ne találgass: kérd meg a felhasználót, hogy húzza be ezt a PDF-et a csetbe, vagy jelöld ⚠️-tel.\n`
    out += i < pages.length ? `\nnextPage: ${i + 1} (olvass tovább)\n` : '\nA forrás végére értél.\n'
    if (src.status === 'inbox') await vault.updateSource(id, { status: 'processing' })
    return text(out)
  }))

  server.registerTool('note_add', {
    title: 'Feljegyzés rögzítése',
    description: 'A felhasználó élőben közölt ténye vagy javítása forrásként (pl. „2023 óta nem szedem a X-et”). Utána wiki_write-tal építsd be, erre a forrásra hivatkozva. Csak akkor, ha a felhasználó maga mondta.',
    inputSchema: {
      text: z.string().describe('Ki mit mondott, pontosan'),
      occasion: z.string().describe('Alkalom, pl. „2026-12-06 beszélgetés”'),
    },
  }, safe(async ({ text: t, occasion }: { text: string; occasion: string }) => {
    const entry = await addNote(vault, t, occasion)
    return text({ id: entry.id, cite: { id: entry.id, page: 1 }, next: 'Építsd be wiki_write-tal (sourceId és final:true).' })
  }))

  server.registerTool('wiki_read', {
    title: 'Wikioldal olvasása',
    description: 'Egy oldal tartalma frontmatterrel (verzió, források). WIKI.md = szabályok, index.md = tartalomjegyzék, log.md = változásnapló. version-nel korábbi állapot olvasható.',
    inputSchema: { path: z.string(), version: z.number().int().positive().optional() },
  }, safe(async ({ path: p, version }: { path: string; version?: number }) => text(await readPage(vault, p, version))))

  server.registerTool('wiki_write', {
    title: 'Wikioldalak írása',
    description: 'Oldalak létrehozása vagy módosítása (max. 50/hívás). Minden oldal (overview.md kivételével) forrást igényel; hiba esetén semmi sem íródik ki. Egy forrás feldolgozásának utolsó hívásában sourceId + final:true.',
    inputSchema: {
      pages: z.array(pageInput),
      logEntry: z.string().describe('Egy mondat: mi változott és miért'),
      sourceId: z.string().optional().describe('A feldolgozott forrás azonosítója'),
      final: z.boolean().optional().describe('true: a forrás összes oldala kész, a forrás feldolgozottnak jelölhető'),
    },
  }, safe(async (args: { pages: z.infer<typeof pageInput>[]; logEntry: string; sourceId?: string; final?: boolean }) => text(await writePages(vault, args))))

  server.registerTool('wiki_search', {
    title: 'Keresés',
    description: 'Szavas keresés a wikioldalakban és a források szövegében (ékezetfüggetlen). A találat után olvasd el a teljes oldalt.',
    inputSchema: { query: z.string(), limit: z.number().int().positive().max(50).optional() },
  }, safe(async ({ query, limit }: { query: string; limit?: number }) => text(await search(vault, query, limit))))

  server.registerTool('wiki_changes', {
    title: 'Változások',
    description: 'A wiki változásai sorszámmal (legújabb elöl): mi, mikor, melyik forrás alapján változott.',
    inputSchema: { since: z.number().int().optional(), path: z.string().optional(), limit: z.number().int().positive().max(200).optional() },
  }, safe(async (args: { since?: number; path?: string; limit?: number }) => text(await listChanges(vault, args))))

  server.registerTool('wiki_revert', {
    title: 'Változás visszavonása',
    description: 'Egy változás visszavonása a sorszáma alapján (wiki_changes). Csak ha a felhasználó kéri, vagy a hiba egyértelmű. A visszavonás maga is új, visszavonható változás.',
    inputSchema: { seq: z.number().int().positive(), reason: z.string() },
  }, safe(async ({ seq, reason }: { seq: number; reason: string }) => text(await revert(vault, seq, reason))))

  server.registerTool('source_reprocess', {
    title: 'Forrás újrafeldolgozása',
    description: 'Egy forrás visszaküldése feldolgozásra konkrét indokkal (pl. hibás érték). A meglévő oldalak élnek tovább; javítsd őket helyben.',
    inputSchema: { id: z.string(), reason: z.string() },
  }, safe(async ({ id, reason }: { id: string; reason: string }) => {
    const s = await vault.updateSource(id, { status: 'reprocess', reprocessReason: reason })
    return text({ id: s.id, status: s.status, existingPages: s.pagesWritten })
  }))

  server.registerTool('wiki_lint', {
    title: 'Ellenőrzés',
    description: 'Karbantartási jelentés: forrás nélküli oldalak, ismeretlen források, hibás linkek, árva oldalak, rendezetlen labortáblák, ⚠️ jelölések, szkennelt oldalak, és a feldolgozottság aránya.',
    inputSchema: {},
  }, safe(async () => text(await lint(vault))))

  server.registerTool('wiki_export', {
    title: 'Nyomtatható export',
    description: 'Egy vagy több oldalból nyomtatható HTML-t készít az exports/ mappába (pl. orvosi összefoglaló). A fájl útvonalát adja vissza.',
    inputSchema: { paths: z.array(z.string()).min(1), title: z.string() },
  }, safe(async ({ paths, title }: { paths: string[]; title: string }) => {
    const out = await exportHtml(vault, paths, title)
    return text({ file: out.link, hint: remote ? 'A fájl a Drive „Egészség-wiki/exports” mappájában van; letöltés után böngészőben nyomtatható.' : 'Nyisd meg böngészőben, és nyomtasd ki vagy mentsd PDF-be.' })
  }))

  // ---------- skillek promptként ----------
  server.registerPrompt('elso-lepesek', { title: PROMPTS['elso-lepesek'].title, description: PROMPTS['elso-lepesek'].description },
    () => userPrompt(PROMPTS['elso-lepesek'].text(vault.root)))
  server.registerPrompt('wiki-epites', { title: PROMPTS['wiki-epites'].title, description: PROMPTS['wiki-epites'].description },
    () => userPrompt(PROMPTS['wiki-epites'].text()))
  server.registerPrompt('karbantartas', { title: PROMPTS.karbantartas.title, description: PROMPTS.karbantartas.description },
    () => userPrompt(PROMPTS.karbantartas.text()))
  server.registerPrompt('orvosi-osszefoglalo', {
    title: PROMPTS['orvosi-osszefoglalo'].title,
    description: PROMPTS['orvosi-osszefoglalo'].description,
    argsSchema: {
      szakterulet: z.string().optional().describe(PROMPTS['orvosi-osszefoglalo'].args.szakterulet),
      cel: z.string().optional().describe(PROMPTS['orvosi-osszefoglalo'].args.cel),
    },
  }, (args: { szakterulet?: string; cel?: string }) => userPrompt(PROMPTS['orvosi-osszefoglalo'].text(args)))
  server.registerPrompt('eletmod-javaslatok', { title: PROMPTS['eletmod-javaslatok'].title, description: PROMPTS['eletmod-javaslatok'].description },
    () => userPrompt(PROMPTS['eletmod-javaslatok'].text()))

  return server
}

function userPrompt(t: string) {
  return { messages: [{ role: 'user' as const, content: { type: 'text' as const, text: t } }] }
}
