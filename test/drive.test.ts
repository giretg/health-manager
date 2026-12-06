import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { DriveStorage } from '../src/drive-storage.js'
import { Vault, DIRS } from '../src/vault.js'
import { importSources, dropItems } from '../src/sources.js'
import { writePages, revert, readPage, lint } from '../src/wiki.js'
import { FakeDrive } from './fake-drive.js'

const storageFor = (drive: FakeDrive) => new DriveStorage(async () => drive.token, { fetch: drive.fetch })

test('Drive-tároló: gyökérmappa egyszer jön létre, írás-olvasás-lista-mozgatás-kuka', async () => {
  const drive = new FakeDrive()
  const st = storageFor(drive)
  await st.writeText('wiki/labs/a.md', 'első')
  await st.writeText('wiki/labs/a.md', 'második')
  assert.equal(await st.readText('wiki/labs/a.md'), 'második')
  // új példány (új kérés) ugyanazt a gyökeret találja meg
  const st2 = storageFor(drive)
  assert.equal(await st2.readText('wiki/labs/a.md'), 'második')
  const roots = [...drive.files.values()].filter((f) => f.appProperties?.healthwiki === 'root')
  assert.equal(roots.length, 1)
  assert.equal(roots[0].name, 'Egészség-wiki')
  assert.deepEqual((await st2.list('wiki')).map((e) => e), [{ name: 'labs', isDir: true }])
  await st2.writeBytes('Bedobo/x.pdf', Buffer.from([0, 1, 2, 255]))
  await st2.move('Bedobo/x.pdf', 'Bedobo/betoltve/x.pdf')
  assert.deepEqual([...(await storageFor(drive).readBytes('Bedobo/betoltve/x.pdf'))!], [0, 1, 2, 255])
  assert.equal(await storageFor(drive).readBytes('Bedobo/x.pdf'), null)
  await st2.remove('wiki/labs/a.md')
  assert.equal(await storageFor(drive).readText('wiki/labs/a.md'), null)
  assert.match(await st2.linkFor('Bedobo/betoltve/x.pdf'), /^https:\/\/drive\.google\.com\/file\/d\//)
})

test('Drive-tároló: rossz token érthető hibát ad', async () => {
  const drive = new FakeDrive()
  const st = new DriveStorage(async () => 'rossz', { fetch: drive.fetch })
  await assert.rejects(st.readText('x'), /Google Drive hiba \(401\)/)
})

test('teljes folyamat Drive-on: betöltés a Bedobóból, wiki írás, index, visszavonás', async () => {
  const drive = new FakeDrive()
  const vault = new Vault(storageFor(drive))
  await vault.init()
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage().drawText('Glukoz 6.4 mmol/l (3.9-6.1) H  Szent Janos Korhaz Laboratorium 2024-03-01', { x: 30, y: 700, size: 10, font })
  await vault.storage.writeBytes(`${DIRS.drop}/lelet.pdf`, Buffer.from(await doc.save()))

  const fresh = new Vault(storageFor(drive))
  const res = await importSources(fresh, await dropItems(fresh))
  assert.equal(res.imported.length, 1)
  const id = res.imported[0].id
  await writePages(fresh, { logEntry: 'x', sourceId: id, final: true, pages: [
    { path: 'labs/glukoz.md', type: 'lab', title: 'Glükóz', summary: 'vércukor', body: '## Mérések\n\n- 6.4', sources: [{ id, page: 1 }] },
  ] })
  await writePages(fresh, { logEntry: 'y', pages: [{ path: 'labs/glukoz.md', mode: 'appendToSection', section: 'Mérések', content: '- 7.0' }] })

  const later = new Vault(storageFor(drive))
  assert.match(await readPage(later, 'index.md'), /labs\/glukoz\.md/)
  const last = (await later.changes()).at(-1)!
  await revert(later, last.seq, 'teszt')
  assert.doesNotMatch((await new Vault(storageFor(drive)).readPage('labs/glukoz.md'))!.body, /7\.0/)
  const report = await lint(new Vault(storageFor(drive)))
  assert.equal(report.coverage.done, 1)
  assert.deepEqual((await later.storage.list(DIRS.dropDone)).map((e) => e.name), ['lelet.pdf'])
})
