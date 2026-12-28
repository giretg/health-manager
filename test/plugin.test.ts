import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { promises as fs, readFileSync, readdirSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { FolderStorage } from '../src/storage.js'
import { guessDocument, INTERVIEW_TOPICS } from '../src/journey.js'
import { VERSION } from '../src/version.js'

const PLUGIN = path.resolve('plugins/exai-egeszseg-asszisztens')
const MOTOR = path.join(PLUGIN, 'skills/alap/scripts/motor.mjs')
let dir = ''
let downloads = ''

const run = (args: string[], input?: unknown) => {
  const r = spawnSync(process.execPath, [MOTOR, '--dir', dir, ...args], { encoding: 'utf8', input: input === undefined ? '' : JSON.stringify(input) })
  return { code: r.status, out: r.stdout, err: r.stderr, json: () => JSON.parse(r.stdout) }
}

async function pdf(name: string, lines: string[]) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  lines.forEach((l, i) => page.drawText(l, { x: 50, y: 780 - i * 18, size: 12, font }))
  await fs.writeFile(path.join(downloads, name), await doc.save())
}

before(async () => {
  dir = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'exai-')), 'EXAI Egeszseg asszisztens')
  downloads = await fs.mkdtemp(path.join(os.tmpdir(), 'letoltesek-'))
  await pdf('doc1.pdf', ['Minta Korhaz Laboratorium', 'Beteg: Minta Bela TAJ: 000000000', 'Mintavetel: 2021.05.10.', 'Glukoz 5.6 mmol/l Referencia tartomany 3.9-6.1'])
  await pdf('doc2.pdf', ['Minta Korhaz Laboratorium', 'Beteg: Minta Bela', 'Mintavetel: 2025-11-03', 'Glukoz 6.9 mmol/l Referencia tartomany 3.9-6.1'])
  await pdf('doc3.pdf', ['ZAROJELENTES', 'Beteg: Minta Bela, szul. 1970.01.01.', 'Felvetel: 2019.02.03.', 'Diagnozis: epekovesseg'])
  await pdf('doc4.pdf', ['Ambulans lap, szakrendeles', 'Beteg: Minta Bela', '2024.06.01', 'Diagnozis: magas vernyomas'])
  await pdf('szamla.pdf', ['Aram szamla, szolgaltato: Minta Energia Zrt.', 'Fizetendo osszeg: 12 000 Ft', 'Kelt: 2025.10.01'])
})

test('a lefordított motor verziója megegyezik a forráséval és a pluginéval', () => {
  assert.equal(execFileSync(process.execPath, [MOTOR, 'version'], { encoding: 'utf8' }).trim(), VERSION)
  for (const f of [path.join(PLUGIN, '.claude-plugin/plugin.json'), 'package.json', 'manifest.json']) assert.equal(JSON.parse(readFileSync(f, 'utf8')).version, VERSION, f)
})

test('a skillek neve egyezik a mappájukkal, és csak létező parancsra, skillre hivatkoznak', () => {
  const skills = readdirSync(path.join(PLUGIN, 'skills'))
  const help = execFileSync(process.execPath, [MOTOR, '--help'], { encoding: 'utf8' })
  for (const s of skills) {
    const md = readFileSync(path.join(PLUGIN, 'skills', s, 'SKILL.md'), 'utf8')
    assert.match(md, new RegExp(`^---\\nname: ${s}\\ndescription: .{40,1024}\\n---`), s)
    for (const [, ref] of md.matchAll(/`([a-z-]+)` skill/g)) assert.ok(skills.includes(ref), `${s} → ${ref}`)
    for (const [, cmd] of md.matchAll(/`(status|init|candidates|import|queue|read|page|write|move|note|interview|interview-save|standing-instruction|measurements|search|lint|changes|revert|reprocess|export|viewer|viewer-settings)\b/g)) assert.match(help, new RegExp(`^  ${cmd}\\b`, 'm'), `${s}: ${cmd}`)
    for (const [, link] of md.matchAll(/\]\((references\/[^)]+)\)/g)) assert.ok(existsSync(path.join(PLUGIN, 'skills', s, link)), link)
  }
})

test('teljes út: leletek → feldolgozás → interjú → használat', () => {
  // elgépelt mappa nem hoz létre új wikit
  const typo = run(['status'])
  assert.equal(typo.code, 1)
  assert.match(typo.err, /még nincs wiki/)
  assert.equal(existsSync(dir), false)

  assert.equal(run(['init']).json().stage, 'leletek')

  // az állandó utasítást egyszer ajánlja fel; a README ugyanazt a szöveget adja
  assert.match(run(['status']).json().setup.todo, /standing-instruction/)
  const { text } = run(['standing-instruction']).json()
  assert.ok(readFileSync(path.join(PLUGIN, 'README.md'), 'utf8').includes(`> ${text}\n`))
  assert.equal(run(['status']).json().setup, undefined)

  const c = run(['candidates', downloads]).json()
  assert.equal(c.likely.length, 4)
  assert.equal(c.otherPdfs, 1)
  const imp = run(['import', '--likely', downloads]).json()
  assert.equal(imp.imported, 4)
  assert.equal(imp.status.stage, 'feldolgozas')
  assert.equal(readdirSync(downloads).length, 5, 'az eredeti fájlok a helyükön maradnak')
  assert.equal(run(['candidates', downloads]).json().alreadyImported, 4)

  // sorrend: a zárójelentés és a laborok elöl, újabbtól a régebbi felé, az ambuláns lap a végén
  const q = run(['queue']).json()
  assert.deepEqual(q.items.map((i: { fileName: string }) => i.fileName), ['doc2.pdf', 'doc1.pdf', 'doc3.pdf', 'doc4.pdf'])

  // a megkezdett lelet előre kerül
  assert.match(run(['read', q.items[3].id]).out, /magas vernyomas/)
  assert.equal(run(['queue']).json().items[0].fileName, 'doc4.pdf')

  const lab = (date: string, v: string) => `| ${date} | ${v} | mmol/l | 3,9-6,1 | | x |`
  const head = '## Mérések\n\n| dátum | érték | egység | ref. tartomány | jelzés | forrás |\n|---|---|---|---|---|---|\n'
  q.items.forEach((it: { id: string }, i: number) => {
    const pages: unknown[] = [{ path: `sources/lelet-${i}.md`, type: 'source', source_date: 'unknown', title: `Lelet ${i}`, summary: 's', body: 'b', sources: [{ id: it.id, page: 1 }] }]
    if (i === 0) pages.push({ path: 'labs/glukoz.md', type: 'lab', title: 'Glükóz', summary: 's', body: head + lab('2025-11-03', '6,9'), sources: [{ id: it.id, page: 1 }] })
    if (i === 1) pages.push({ path: 'labs/glukoz.md', mode: 'replaceSection', section: 'Mérések', content: head.split('\n\n')[1] + lab('2021-05-10', '5.6') + '\n' + lab('2025-11-03', '6,9'), sources: [{ id: it.id, page: 1 }] })
    const w = run(['write'], { logEntry: 'lelet', sourceId: it.id, final: true, pages })
    assert.equal(w.code, 0, w.err)
  })
  assert.deepEqual(run(['measurements']).json()[0].measurements.map((m: { value: number }) => m.value), [5.6, 6.9])

  const st = run(['status']).json()
  assert.equal(st.stage, 'interju')
  assert.equal(st.interview.next, 'alapadatok')

  // félbehagyott témakör ugyanott folytatható
  assert.equal(run(['interview-save'], { topic: 'alapadatok', status: 'partial', answers: '55 éves.' }).json().next, 'alapadatok')
  for (const t of INTERVIEW_TOPICS) {
    const s = run(['interview-save'], t.key === 'lelki' ? { topic: t.key, status: 'skipped' } : { topic: t.key, status: 'done', answers: `Válasz: „${t.title}”` }).json()
    if (s.sourceId) assert.equal(run(['write'], { logEntry: 'interjú', sourceId: s.sourceId, final: true, pages: [{ path: s.writePage, type: 'profile', title: t.title, summary: 's', body: '## Tények\n\nx', sources: [{ id: s.sourceId, page: 1 }] }] }).code, 0)
  }
  const end = run(['status']).json()
  assert.equal(end.stage, 'hasznalat')
  assert.equal(end.unwrittenNotes.length, 1, 'a félbehagyott válasz jegyzete még nincs beépítve')
  assert.match(run(['page', 'index.md']).out, /## Rólam/)
  assert.match(run(['export', 'profile/celok.md', '--title', 'Felkészítő']).out, /exports/)
})

test('hibás bemenet: érthető üzenet, nem nulla kilépési kód, nincs írás', () => {
  for (const [args, input, re] of [
    [['write'], { logEntry: 'x', pages: [{ path: 'labs/a.md', type: 'lab', title: 'a', summary: 'a', body: 'a' }] }, /forrás nélküli/],
    [['interview-save'], { topic: 'nincs', status: 'done', answers: 'x' }, /Ismeretlen témakör/],
    [['interview-save'], { topic: 'celok', status: 'done' }, /answers kötelező/],
    [['note'], {}, /note bemenete/],
    [['nincs-ilyen'], undefined, /Ismeretlen parancs/],
  ] as const) {
    const r = run([...args], input)
    assert.equal(r.code, 1)
    assert.match(r.err, re)
  }
})

test('dátumbecslés: a jövőbeli és érvénytelen dátum nem számít', () => {
  const g = guessDocument(['Szul.: 1970.01.01 Vizsgalat: 2024. 03. 01. Kontroll: 2031.01.01 Kod: 2024.45.99'], 'x.pdf', new Date('2026-01-01'))
  assert.equal(g.date, '2024-03-01')
})

test('csatolt mappa: ha a törlés tiltott, az írás és a visszavonás akkor is működik', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'exai-eperm-'))
  const st = new FolderStorage(root)
  await st.writeText('a.md', 'egy')
  const eperm = () => Promise.reject(Object.assign(new Error('tiltott'), { code: 'EPERM' }))
  const rename = t.mock.method(fs, 'rename', eperm)
  await st.writeText('a.md', 'kettő')
  assert.equal(await st.readText('a.md'), 'kettő')
  rename.mock.restore()
  t.mock.method(fs, 'rm', eperm)
  await st.remove('a.md')
  assert.equal(await st.exists('a.md'), false)
  assert.equal(readdirSync(path.join(root, '.healthwiki/kuka')).length, 1)
})

test('sérült PDF és nem támogatott fájl nem akasztja meg az utat, a hibakimenet üres marad', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'exai-serult-'))
  const motor = (...args: string[]) => JSON.parse(execFileSync(process.execPath, [MOTOR, '--dir', root, ...args], { encoding: 'utf8' }))
  motor('init')
  const doc = await PDFDocument.create()
  doc.addPage().drawText('Laboratorium', { x: 50, y: 500 })
  const raw = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1')
  // hibás kereszthivatkozási tábla: a PDF-olvasó helyreállítja, de figyelmeztet
  await fs.writeFile(path.join(root, 'Bedobo/javithato.pdf'), raw.replace(/\nxref\n/, '\nxxxx\n').replace(/startxref\s+\d+/, 'startxref\n9'), 'latin1')
  await fs.writeFile(path.join(root, 'Bedobo/rossz.pdf'), 'nem pdf')
  await fs.writeFile(path.join(root, 'Bedobo/tabla.xlsx'), 'x')
  const run1 = spawnSync(process.execPath, [MOTOR, '--dir', root, 'import'], { encoding: 'utf8' })
  assert.equal(run1.stderr, '')
  const imp = JSON.parse(run1.stdout)
  assert.equal(imp.imported, 1)
  assert.equal(imp.skipped.length, 2)
  assert.equal(imp.status.documents.waitingInDropFolder, 0)
  assert.deepEqual(readdirSync(path.join(root, 'Bedobo/nem-olvashato')).sort(), ['rossz.pdf', 'tabla.xlsx'])
})

test('wiki nézegető: önálló oldal, a leletből jövő kód nem fut, az artifact változat nem árul el azonosítót', async () => {
  dir = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'exai-nezo-')), 'wiki')
  run(['init'])
  await fs.writeFile(path.join(dir, 'Bedobo/Minta_Bela_labor.txt'), 'Minta Béla TAJ: 000 000 000 Glükóz 6,9')
  run(['import'])
  const [src] = run(['sources']).json()
  const sources = [{ id: src.id, page: 1 }]
  const body = 'MINTA  Béla, TAJ:\n000 000 000\n\nAzonosító: 000-000-000, fájl: Minta_Bela_labor.txt (minta_bela_labor)\n\n<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) ![k](https://pelda.hu/k.png)\n\n[[labs/glukoz.md]] [[labs/nincs.md]] [[labs/glukoz.md|cukor]] $& </script>'
  const w = run(['write'], { logEntry: 'x', sourceId: src.id, final: true, pages: [
    { path: 'sources/a.md', type: 'source', source_date: '2025-11-03', title: 'Labor, Minta Béla', summary: 's', body, sources },
    { path: 'labs/glukoz.md', type: 'lab', title: 'Glükóz', summary: 's', body: '| dátum | érték | egység | ref. |\n|---|---|---|---|\n| 2025-11-03 | 6,9 | mmol/l | 3,9-6,1 |', sources },
  ] })
  assert.equal(w.code, 0, w.err)
  assert.equal(run(['status']).json().viewer.ready, true, 'az első írás után magától elkészül')
  // tetszőleges, mélyebb szerkezet is írható; a hiányzó mappafőoldalra a lint figyelmeztet
  const deep = (p: string) => ({ path: p, type: 'note', title: 'Őszi terv', summary: 's', body: 'b', sources })
  assert.equal(run(['write'], { logEntry: 'x', pages: [deep('sport.md'), deep('sport/edzesterv/2026-osz/elso-het.md'), deep('sport/edzesterv/attekintes.md')] }).code, 0)
  assert.deepEqual(run(['lint']).json().issues.filter((i: { type: string }) => i.type === 'mappa-fooldal-nelkul').map((i: { path: string }) => i.path), ['sport/edzesterv/2026-osz.md'])

  const read = (f: string) => {
    const html = readFileSync(path.join(dir, f), 'utf8')
    assert.doesNotMatch(html, /(?:src|href)="https?:|@import|__ADAT__/, 'semmit nem tölt be kívülről')
    return { html, data: JSON.parse(/<script type="application\/json" id="adat">(.*?)<\/script>/s.exec(html)![1]) }
  }
  assert.match(run(['status']).json().viewer.todo, /egyszer kérdezd meg/)
  assert.equal(run(['viewer-settings'], { asked: true }).json().todo, undefined, 'csak egyszer kérdez')
  assert.equal(existsSync(path.join(dir, 'exports/wiki-nezegeto-artifact.html')), false, 'döntés nélkül nem készül artifact')
  const local = read('wiki-nezegeto.html').data
  const page = local.pages.find((p: { id: string }) => p.id === 'sources--a')
  assert.doesNotMatch(page.html, /<(script|img)|href="javascript/)
  assert.match(page.html, /<a href="#labs--glukoz">Glükóz<\/a> labs\/nincs <a href="#labs--glukoz">cukor<\/a> \$&amp;/)
  assert.ok(local.pages.some((p: { path: string }) => p.path === 'sport/edzesterv/2026-osz/elso-het'))
  assert.deepEqual(local.pages.find((p: { id: string }) => p.id === 'labs--glukoz').back, ['sources--a'])
  assert.ok(existsSync(path.join(dir, decodeURIComponent(local.sources[src.id].file))), 'az eredeti lelet megnyitható')

  assert.match(run(['viewer-settings'], { artifact: true }).err, /kitakarni/)
  const asked = run(['viewer-settings'], { artifact: true, hide: ['Minta Béla'] }).json()
  assert.ok(existsSync(asked.artifactFile), 'az igen után külön parancs nélkül elkészül')
  assert.match(asked.todo, /még nincs feltöltve/)
  assert.doesNotMatch(read('exports/wiki-nezegeto-artifact.html').html, /Minta\s+Béla|Minta_Bela|000[\s-]?000[\s-]?000/i)
  const saved = run(['viewer-settings'], { url: 'https://claude.ai/artifact/x' }).json()
  assert.deepEqual([saved.url, saved.todo], ['https://claude.ai/artifact/x', undefined])
  assert.equal(run(['status']).json().viewer.todo, undefined)

  // új információ: mindkét fájl frissül, és az artifactot is frissíteni kell, újabb kérdés nélkül
  const added = run(['write'], { logEntry: 'x', pages: [{ ...deep('sport/uszas.md'), title: 'Úszás Minta Bélával' }] }).json()
  assert.match(added.viewer.todo, /kérdés nélkül/)
  assert.ok(read('wiki-nezegeto.html').html.includes('Úszás Minta Bélával'))
  assert.match(read('exports/wiki-nezegeto-artifact.html').html, /Úszás •••val/, 'a ragozott név is kimarad')
  assert.equal(run(['viewer-settings'], { url: 'https://claude.ai/artifact/x' }).json().todo, undefined)
  const [last] = run(['changes', '--limit', '1']).json()
  assert.match(run(['revert', String(last.seq), '--reason', 'x']).json().viewer.todo, /elavult/)
  assert.ok(!read('wiki-nezegeto.html').html.includes('Úszás'))
})

test('wiki nézegető: a frissítés előtti tudásbázisnál az első állapotlekérdezés elkészíti, hibája nem akasztja meg az írást', async () => {
  dir = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'exai-regi-')), 'wiki')
  assert.equal(run(['init']).json().viewer.ready, false, 'üres tudásbázishoz nem készül')
  const id = run(['note'], { text: 'Jól vagyok.', occasion: 'beszélgetés' }).json().sourceId
  const write = (page: string, title: string) => run(['write'], { logEntry: 'x', pages: [{ path: page, type: 'profile', title, summary: 's', body: 'b', sources: [{ id, page: 1 }] }] })
  write('profile/celok.md', 'Célok')
  const file = path.join(dir, 'wiki-nezegeto.html')
  await fs.rename(file, path.join(dir, 'exports/wiki-nezegeto.html'))
  await fs.rm(path.join(dir, '.healthwiki/viewer.json'))
  const v = run(['status']).json().viewer
  assert.match(v.todo, /Új a felhasználónak/)
  assert.deepEqual([v.updated, v.file, fileURLToPath(v.link)], [true, file, file])
  assert.equal(existsSync(path.join(dir, 'exports/wiki-nezegeto.html')), false, 'a régi helyen nem marad elavult példány')
  const first = (await fs.stat(file)).mtimeMs
  assert.equal(run(['status']).json().viewer.updated, undefined)
  assert.equal((await fs.stat(file)).mtimeMs, first, 'változás nélkül nem készül újra')

  await fs.rm(file)
  await fs.mkdir(file)
  const w = write('profile/csalad.md', 'Család')
  assert.equal(w.code, 0, w.err)
  assert.match(w.json().viewer.error, /nem frissült/)
  assert.match(run(['page', 'profile/csalad.md']).out, /Család/)
})

test('áthelyezés: a hivatkozások követik, visszavonható, hibánál semmi sem változik', async () => {
  dir = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'exai-move-')), 'wiki')
  run(['init'])
  await fs.writeFile(path.join(dir, 'Bedobo/lelet.txt'), 'LDL 3,2')
  run(['import'])
  const [src] = run(['sources']).json()
  const page = (p: string, body: string) => ({ path: p, type: 'lab', title: p, summary: 's', body, sources: [{ id: src.id, page: 1 }] })
  run(['write'], { logEntry: 'x', sourceId: src.id, final: true, pages: [page('labs/ldl.md', 'Lásd [[labs/hdl.md]] és [[labs/ldl.md]]'), page('labs/hdl.md', '| 2025-01-01 | 1,2 | mmol/l | > 1,0 |'), page('conditions/a.md', '[[labs/ldl.md#Mérések]] [[labs/ldl.md|LDL]] [[labs/ldl-regi.md]]')] })
  const before = run(['page', 'conditions/a.md']).out

  for (const [moves, re] of [
    [[{ from: 'labs/ldl.md', to: 'labs/v/ldl.md' }, { from: 'labs/nincs.md', to: 'labs/v/x.md' }], /nincs ilyen oldal/],
    [[{ from: 'labs/ldl.md', to: 'labs/hdl.md' }], /foglalt/],
    [[{ from: 'labs/ldl.md', to: 'conditions/ldl.md' }], /csak a labs/],
    [[{ from: 'labs/ldl.md', to: '../ldl.md' }], /érvénytelen/],
  ] as const) assert.match(run(['move'], { moves, logEntry: 'x' }).err, re)
  assert.equal(run(['page', 'conditions/a.md']).out, before)

  const m = run(['move'], { moves: [{ from: 'labs/ldl.md', to: 'labs/verzsirok/ldl.md' }, { from: 'labs/hdl.md', to: 'labs/verzsirok/hdl.md' }], logEntry: 'Vérzsírok' }).json()
  assert.deepEqual(m.linksUpdated, ['conditions/a.md'])
  assert.match(run(['page', 'conditions/a.md']).out, /\[\[labs\/verzsirok\/ldl.md#Mérések\]\] \[\[labs\/verzsirok\/ldl.md\|LDL\]\] \[\[labs\/ldl-regi.md\]\]/)
  assert.match(run(['page', 'labs/verzsirok/ldl.md']).out, /\[\[labs\/verzsirok\/hdl.md\]\] és \[\[labs\/verzsirok\/ldl.md\]\]/)
  assert.equal(run(['page', 'labs/ldl.md']).code, 1)
  assert.equal(run(['measurements']).json()[0].path, 'labs/verzsirok/hdl.md')
  assert.deepEqual(run(['sources']).json()[0].pagesWritten, ['labs/verzsirok/ldl.md', 'labs/verzsirok/hdl.md', 'conditions/a.md'])

  for (const c of [...m.moved].reverse()) assert.equal(run(['revert', String(c.seq), '--reason', 'mégse']).code, 0)
  assert.match(run(['page', 'conditions/a.md']).out, /\[\[labs\/ldl.md#Mérések\]\] \[\[labs\/ldl.md\|LDL\]\]/)
  assert.match(run(['page', 'labs/ldl.md']).out, /Lásd \[\[labs\/hdl.md\]\] és \[\[labs\/ldl.md\]\]/)
  assert.equal(run(['page', 'labs/verzsirok/ldl.md']).code, 1)
})
