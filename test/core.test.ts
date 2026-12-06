import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { Vault, UserError } from '../src/vault.js'
import { importSources, addNote } from '../src/sources.js'
import { writePages, revert, lint, search, exportHtml, readPage } from '../src/wiki.js'
import { createServer } from '../src/server.js'

async function makePdf(file: string, pages: string[][]) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (const lines of pages) {
    const page = doc.addPage([595, 842])
    lines.forEach((line, i) => page.drawText(line, { x: 50, y: 780 - i * 18, size: 12, font }))
  }
  await fs.writeFile(file, await doc.save())
}

async function freshVault() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ewiki-'))
  const vault = new Vault(root)
  await vault.init()
  return vault
}

const LAB_PDF = [
  ['Szent Janos Korhaz Laboratorium', 'Vizsgalat datuma: 2024-03-01', 'Glukoz 6.4 mmol/l (3.9-6.1) H', 'HbA1c 6.1 % (4.0-5.6) H'],
  ['Koleszterin 5.9 mmol/l (<5.2) H', 'Leletet kiadta: Dr. Minta Anna'],
]

async function vaultWithLab() {
  const vault = await freshVault()
  await makePdf(path.join(vault.dropDir, 'labor-2024.pdf'), LAB_PDF)
  const res = await importSources(vault)
  return { vault, id: res.imported[0].id }
}

test('import: PDF a Bedobóból, oldalankénti szöveg, duplikátum nem kerül be kétszer', async () => {
  const vault = await freshVault()
  await makePdf(path.join(vault.dropDir, 'labor.pdf'), LAB_PDF)
  const res = await importSources(vault)
  assert.equal(res.imported.length, 1)
  assert.equal(res.imported[0].pages, 2)
  const text = await vault.sourceText(res.imported[0].id)
  assert.match(text[0], /Glukoz 6\.4/)
  assert.match(text[1], /Koleszterin/)
  assert.deepEqual(await fs.readdir(path.join(vault.dropDir, 'betoltve')), ['labor.pdf'])
  // ugyanaz a fájl még egyszer
  await makePdf(path.join(vault.dropDir, 'masolat.pdf'), LAB_PDF)
  const again = await importSources(vault)
  // a pdf-lib időbélyeget ír, ezért a tartalom eltérhet; azonos bájtokkal teszteljük
  const stored = (await vault.sources())[0]
  await fs.copyFile(path.join(vault.sourcesDir, stored.storedAs), path.join(vault.dropDir, 'ujra.pdf'))
  const dup = await importSources(vault)
  assert.equal(dup.duplicates.length, 1)
  assert.equal(dup.imported.length, 0)
  assert.ok(again.imported.length + again.duplicates.length === 1)
})

test('wiki_write: forrás nélküli oldal és ismeretlen forrás elutasítva, semmi sem íródik ki', async () => {
  const { vault, id } = await vaultWithLab()
  await assert.rejects(writePages(vault, {
    logEntry: 'teszt',
    pages: [
      { path: 'labs/glukoz.md', type: 'lab', title: 'Glükóz', summary: 'vércukor', body: 'x', sources: [{ id, page: 1 }] },
      { path: 'labs/hba1c.md', type: 'lab', title: 'HbA1c', summary: 'x', body: 'x', sources: [] },
    ],
  }), (err: Error) => err instanceof UserError && /forrás nélküli/.test(err.message))
  assert.equal(await vault.readPage('labs/glukoz.md'), null)
  await assert.rejects(writePages(vault, { logEntry: 't', pages: [{ path: 'labs/x.md', type: 'lab', title: 'x', summary: 'x', body: 'x', sources: [{ id: 'src-nincs' }] }] }), /ismeretlen forrás/)
  await assert.rejects(writePages(vault, { logEntry: 't', pages: [{ path: 'labs/x.md', type: 'lab', title: 'x', summary: 'x', body: 'x', sources: [{ id, page: 9 }] }] }), /nincs 9\. oldala/)
  await assert.rejects(writePages(vault, { logEntry: 't', pages: [{ path: '../kivul.md', type: 'lab', title: 'x', summary: 'x', body: 'x', sources: [{ id }] }] }), /érvénytelen útvonal/)
  await assert.rejects(writePages(vault, { logEntry: 't', pages: [{ path: 'sources/a.md', type: 'source', title: 'x', summary: 'x', body: 'x', sources: [{ id }] }] }), /source_date/)
})

test('teljes feldolgozás: oldalak, final, index, verzióütközés, patch, visszavonás', async () => {
  const { vault, id } = await vaultWithLab()
  const res = await writePages(vault, {
    logEntry: 'Labor 2024-03-01 feldolgozva',
    sourceId: id,
    final: true,
    pages: [
      { path: 'sources/2024-03-01-szent-janos-labor.md', type: 'source', source_date: '2024-03-01', title: 'Labor 2024-03-01', summary: 'Szent János, labor', body: '## Tények\n\n- Glükóz 6.4 mmol/l H\n\nLásd [[labs/glukoz.md]].', sources: [{ id, page: 1 }] },
      { path: 'labs/glukoz.md', type: 'lab', title: 'Glükóz (vércukor)', summary: 'éhgyomri vércukor', body: '## Mérések\n\n| dátum | érték | egység | ref. tartomány | jelzés | forrás |\n|---|---|---|---|---|---|\n| 2024-03-01 | 6.4 | mmol/l | 3.9-6.1 | H | [[sources/2024-03-01-szent-janos-labor.md]] |', sources: [{ id, page: 1 }] },
      { path: 'overview.md', type: 'overview', title: 'Áttekintés', summary: 'jelenlegi állapot', body: 'Tartósan magas: [[labs/glukoz.md]]' },
    ],
  })
  assert.equal(res.written.length, 3)
  assert.equal(res.source?.status, 'done')
  const index = await readPage(vault, 'index.md')
  assert.match(index, /Laborértékek/)
  assert.match(index, /labs\/glukoz\.md/)

  // upsert létező oldalra baseVersion nélkül → hiba; rossz verzióval → ütközés
  const page = { path: 'labs/glukoz.md', type: 'lab', title: 'Glükóz', summary: 's', body: 'új', sources: [{ id, page: 1 }] }
  await assert.rejects(writePages(vault, { logEntry: 't', pages: [page] }), /baseVersion/)
  await assert.rejects(writePages(vault, { logEntry: 't', pages: [{ ...page, baseVersion: 7 }] }), /ütközés/)

  // régebbi mérés hozzáfűzése → a lint rendezetlen táblát jelez
  await writePages(vault, { logEntry: 'régi mérés', pages: [{ path: 'labs/glukoz.md', mode: 'appendToSection', section: 'Mérések', content: '| 2023-01-10 | 5.8 | mmol/l | 3.9-6.1 | | x |' }] })
  const report = await lint(vault)
  assert.ok(report.issues.some((i) => i.type === 'rendezetlen-tabla' && i.path === 'labs/glukoz.md'))
  assert.equal(report.coverage.done, 1)
  const after = await vault.readPage('labs/glukoz.md')
  assert.equal(after?.fm.version, 2)

  // visszavonás: a 2. verzió visszaáll az 1. tartalmára, 3. verzióként
  const changes = await vault.changes()
  const last = changes.at(-1)!
  const rv = await revert(vault, last.seq, 'rossz helyre került')
  assert.equal(rv.toVersion, 3)
  const restored = await vault.readPage('labs/glukoz.md')
  assert.doesNotMatch(restored!.body, /2023-01-10/)
  assert.equal(restored!.fm.version, 3)
  const v2 = await readPage(vault, 'labs/glukoz.md', 2)
  assert.match(v2, /2023-01-10/)

  // létrehozás visszavonása = törlés
  const created = changes.find((c) => c.path === 'overview.md')!
  await revert(vault, created.seq, 'teszt')
  assert.equal(await vault.readPage('overview.md'), null)

  // replaceText pontos darabszámmal
  await writePages(vault, { logEntry: 'elírás', pages: [{ path: 'sources/2024-03-01-szent-janos-labor.md', mode: 'replaceText', find: 'Glükóz 6.4', replace: 'Glükóz 6,4' }] })
  await assert.rejects(writePages(vault, { logEntry: 'x', pages: [{ path: 'sources/2024-03-01-szent-janos-labor.md', mode: 'replaceText', find: 'nincs ilyen', replace: 'y' }] }), /0× fordul elő/)
})

test('feljegyzés, keresés, export', async () => {
  const { vault, id } = await vaultWithLab()
  const note = await addNote(vault, '2023 óta nem szedem a metformint.', '2026-12-06 beszélgetés')
  await writePages(vault, {
    logEntry: 'gyógyszer', sourceId: note.id, final: true,
    pages: [{ path: 'medications/metformin.md', type: 'medication', title: 'Metformin', summary: 'vércukorcsökkentő', body: '## Tények\n\n2023 óta nem szedi.', sources: [{ id: note.id, page: 1 }, { id, page: 1 }] }],
  })
  const hits = await search(vault, 'metformin')
  assert.equal(hits[0].ref, 'medications/metformin.md')
  const srcHits = await search(vault, 'koleszterin')
  assert.ok(srcHits.some((h) => h.kind === 'source' && h.ref.endsWith('p.2')))
  const file = await exportHtml(vault, ['medications/metformin.md'], 'Vizit összefoglaló')
  const html = await fs.readFile(file, 'utf8')
  assert.match(html, /Metformin|2023 óta/)
  assert.match(html, new RegExp(note.id))
})

test('MCP szerver: eszközök és promptok elérhetők, hibát isError-ral ad vissza', async () => {
  const vault = await freshVault()
  await makePdf(path.join(vault.dropDir, 'lelet.pdf'), LAB_PDF)
  const server = await createServer(vault)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'teszt', version: '0' })
  await Promise.all([server.connect(a), client.connect(b)])
  const tools = (await client.listTools()).tools.map((t) => t.name)
  for (const name of ['wiki_status', 'source_import', 'source_read', 'wiki_write', 'wiki_lint', 'wiki_revert', 'note_add', 'wiki_export']) assert.ok(tools.includes(name), name)
  const prompts = (await client.listPrompts()).prompts.map((p) => p.name)
  assert.deepEqual(prompts.sort(), ['eletmod-javaslatok', 'elso-lepesek', 'karbantartas', 'orvosi-osszefoglalo', 'wiki-epites'])
  const imp = await client.callTool({ name: 'source_import', arguments: {} })
  const id = JSON.parse((imp.content as { text: string }[])[0].text).imported[0].id
  const read = await client.callTool({ name: 'source_read', arguments: { id } })
  assert.match((read.content as { text: string }[])[0].text, /--- 2\. oldal ---/)
  const bad = await client.callTool({ name: 'wiki_write', arguments: { logEntry: 'x', pages: [{ path: 'labs/a.md', type: 'lab', title: 'a', summary: 'a', body: 'a' }] } })
  assert.equal(bad.isError, true)
  const prompt = await client.getPrompt({ name: 'orvosi-osszefoglalo', arguments: { szakterulet: 'belgyógyászat' } })
  assert.match((prompt.messages[0].content as { text: string }).text, /belgyógyászat/)
  await client.close()
})
