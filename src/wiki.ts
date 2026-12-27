import { marked } from 'marked'
import {
  Vault, UserError, GENERATED, DIRS, serializePage,
  type WikiPage, type SourceRef, type PageFrontmatter, type ChangeEntry, type SourceEntry,
} from './vault.js'

export const PATH_RE = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*\.md$/
const NO_SOURCE_NEEDED = new Set(['overview.md'])
const DATE_RE = /^(\d{4}-\d{2}-\d{2}|unknown)$/

export type PageInput = {
  path: string
  mode?: 'upsert' | 'appendToSection' | 'replaceSection' | 'replaceText'
  baseVersion?: number
  type?: string
  title?: string
  summary?: string
  sources?: SourceRef[]
  source_date?: string
  body?: string
  section?: string
  content?: string
  find?: string
  replace?: string
  expectedCount?: number
}

export type WriteInput = { pages: PageInput[]; logEntry: string; sourceId?: string; final?: boolean }

export type WriteResult = {
  written: { path: string; version: number; action: 'create' | 'update' }[]
  source?: { id: string; status: string }
}

/** Minden oldalt előbb ellenőriz; ha bármelyik hibás, semmit sem ír (mindent vagy semmit). */
export async function writePages(vault: Vault, input: WriteInput): Promise<WriteResult> {
  if (!input.pages?.length) throw new UserError('Legalább egy oldal kell.')
  if (input.pages.length > 50) throw new UserError('Egy hívásban legfeljebb 50 oldal írható.')
  if (!input.logEntry?.trim()) throw new UserError('A logEntry kötelező: egy mondat arról, mi változott és miért.')
  const registry = new Map((await vault.sources()).map((s) => [s.id, s]))
  if (input.sourceId && !registry.has(input.sourceId)) throw new UserError(`Ismeretlen sourceId: ${input.sourceId}`)

  const seen = new Set<string>()
  const planned: { next: WikiPage; prev: WikiPage | null }[] = []
  const errors: string[] = []
  for (const p of input.pages) {
    try {
      if (seen.has(p.path)) throw new UserError('ugyanaz az oldal kétszer szerepel a hívásban')
      seen.add(p.path)
      planned.push(await planPage(vault, p, registry))
    } catch (err) {
      if (!(err instanceof UserError)) throw err
      errors.push(`${p.path}: ${err.message}`)
    }
  }
  if (errors.length) throw new UserError(`Semmi sem íródott ki. Hibák:\n- ${errors.join('\n- ')}`)

  const result: WriteResult = { written: [] }
  for (const { next, prev } of planned) {
    if (prev) await vault.snapshot(prev)
    await vault.writePage(next)
    await vault.appendChange({
      path: next.path, action: prev ? 'update' : 'create',
      fromVersion: prev?.fm.version ?? null, toVersion: next.fm.version,
      sourceIds: [...new Set(next.fm.sources.map((s) => s.id))], logEntry: input.logEntry.trim(),
    })
    result.written.push({ path: next.path, version: next.fm.version, action: prev ? 'update' : 'create' })
  }

  if (input.sourceId) {
    const src = registry.get(input.sourceId)!
    const pagesWritten = [...new Set([...src.pagesWritten, ...result.written.map((w) => w.path)])]
    const updated = await vault.updateSource(input.sourceId, input.final
      ? { status: 'done', pagesWritten, processedAt: new Date().toISOString(), reprocessReason: undefined }
      : { status: 'processing', pagesWritten })
    result.source = { id: updated.id, status: updated.status }
  }
  await regenerate(vault)
  return result
}

async function planPage(vault: Vault, p: PageInput, registry: Map<string, SourceEntry>) {
  if (!PATH_RE.test(p.path) || GENERATED.has(p.path)) {
    throw new UserError('érvénytelen útvonal (kisbetűs ASCII, kötőjel, perjel, .md; WIKI.md, index.md, log.md nem írható)')
  }
  const prev = await vault.readPage(p.path)
  const mode = p.mode ?? 'upsert'
  const now = new Date().toISOString()
  let fm: PageFrontmatter
  let body: string

  if (mode === 'upsert') {
    if (prev && p.baseVersion === undefined) {
      throw new UserError(`az oldal már létezik (${prev.fm.version}. verzió): teljes felülíráshoz add meg a baseVersion-t, vagy használj patch módot`)
    }
    if (prev && p.baseVersion !== prev.fm.version) {
      throw new UserError(`ütközés: az oldal közben a ${prev.fm.version}. verzióra változott (te a ${p.baseVersion}.-ből indultál). Olvasd újra, és fésüld össze.`)
    }
    for (const field of ['type', 'title', 'summary', 'body'] as const) {
      if (!p[field]?.trim()) throw new UserError(`hiányzó mező: ${field}`)
    }
    fm = {
      ...(prev?.fm ?? {}),
      type: p.type!, title: p.title!, summary: p.summary!,
      sources: p.sources ?? [], version: (prev?.fm.version ?? 0) + 1, updated: now,
    }
    if (p.source_date !== undefined) fm.source_date = p.source_date
    body = p.body!
  } else {
    if (!prev) throw new UserError(`${mode} csak létező oldalon működik; új oldalhoz upsert kell`)
    if (p.baseVersion !== undefined && p.baseVersion !== prev.fm.version) {
      throw new UserError(`ütközés: az oldal közben a ${prev.fm.version}. verzióra változott. Olvasd újra.`)
    }
    fm = { ...prev.fm, version: prev.fm.version + 1, updated: now }
    if (p.title) fm.title = p.title
    if (p.summary) fm.summary = p.summary
    if (p.source_date !== undefined) fm.source_date = p.source_date
    fm.sources = mergeSources(prev.fm.sources, p.sources ?? [])
    body = applyPatch(prev.body, mode, p)
  }

  if (!NO_SOURCE_NEEDED.has(p.path) && fm.sources.length === 0) {
    throw new UserError('forrás nélküli oldal: a sources mezőben legalább egy {id, page} hivatkozás kell')
  }
  for (const ref of fm.sources) {
    const src = registry.get(ref.id)
    if (!src) throw new UserError(`ismeretlen forrás: ${ref.id} (a source_list mutatja a létezőket)`)
    if (ref.page !== undefined && (ref.page < 1 || ref.page > src.pageCount)) {
      throw new UserError(`a ${ref.id} forrásnak nincs ${ref.page}. oldala (${src.pageCount} oldalas)`)
    }
  }
  if (fm.type === 'source') {
    if (!fm.source_date || !DATE_RE.test(fm.source_date)) {
      throw new UserError('forrásoldalon kötelező a source_date (ÉÉÉÉ-HH-NN vagy unknown, a lelet saját dátuma)')
    }
  }
  return { next: { path: p.path, fm, body }, prev }
}

function mergeSources(a: SourceRef[], b: SourceRef[]): SourceRef[] {
  const out = [...a]
  for (const ref of b) {
    if (!out.some((r) => r.id === ref.id && r.page === ref.page && r.section === ref.section)) out.push(ref)
  }
  return out
}

/** A `## Cím` szakasz határai (a következő azonos vagy magasabb szintű címig). */
function findSection(body: string, heading: string) {
  const lines = body.split('\n')
  const want = heading.replace(/^#+\s*/, '').trim().toLowerCase()
  const start = lines.findIndex((l) => /^#{1,6}\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === want)
  if (start < 0) return null
  const level = /^(#+)/.exec(lines[start])![1].length
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const m = /^(#+)\s/.exec(lines[i])
    if (m && m[1].length <= level) { end = i; break }
  }
  return { lines, start, end, level }
}

function applyPatch(body: string, mode: PageInput['mode'], p: PageInput): string {
  if (mode === 'replaceText') {
    if (!p.find) throw new UserError('replaceText-hez find kell')
    const scope = p.section ? findSection(body, p.section) : null
    if (p.section && !scope) throw new UserError(`nincs ilyen szakasz: ${p.section}`)
    const target = scope ? scope.lines.slice(scope.start, scope.end).join('\n') : body
    const count = target.split(p.find).length - 1
    const expected = p.expectedCount ?? 1
    if (count !== expected) throw new UserError(`a keresett szöveg ${count}× fordul elő, nem ${expected}×`)
    const replaced = target.split(p.find).join(p.replace ?? '')
    if (!scope) return replaced
    return [...scope.lines.slice(0, scope.start), replaced, ...scope.lines.slice(scope.end)].join('\n')
  }
  if (!p.section) throw new UserError(`${mode}-hoz section (szakaszcím) kell`)
  if (p.content === undefined) throw new UserError(`${mode}-hoz content kell`)
  const sec = findSection(body, p.section)
  const heading = /^#/.test(p.section) ? p.section : `## ${p.section}`
  if (!sec) return `${body.trimEnd()}\n\n${heading}\n\n${p.content.trim()}\n`
  const { lines, start, end } = sec
  if (mode === 'appendToSection') {
    let insertAt = end
    while (insertAt > start + 1 && lines[insertAt - 1].trim() === '') insertAt--
    return [...lines.slice(0, insertAt), p.content.trimEnd(), ...(end < lines.length ? [''] : []), ...lines.slice(end)].join('\n')
  }
  return [...lines.slice(0, start + 1), '', p.content.trim(), ...(end < lines.length ? [''] : []), ...lines.slice(end)].join('\n')
}

// ---------- generált index.md és log.md ----------
const GROUPS: [string, string][] = [
  ['', 'Áttekintés'], ['profile/', 'Rólam'], ['sources/', 'Leletek'], ['labs/', 'Laborértékek'], ['conditions/', 'Diagnózisok'],
  ['medications/', 'Gyógyszerek'], ['providers/', 'Orvosok és intézmények'], ['analyses/', 'Elemzések'],
]

export async function regenerate(vault: Vault): Promise<void> {
  const pages = (await vault.pageMeta()).map((m) => ({ path: m.path, fm: m }))
  const sources = await vault.sources()
  const pending = sources.filter((s) => s.status !== 'done').length
  let index = `# Tartalom\n\n_Generált fájl, ne szerkeszd. ${pages.length} oldal, ${sources.length} forrás, ebből ${pending} feldolgozatlan._\n`
  for (const [prefix, title] of GROUPS) {
    const group = pages.filter((p) => (prefix ? p.path.startsWith(prefix) : !p.path.includes('/')))
    if (!group.length) continue
    index += `\n## ${title}\n\n`
    for (const p of group) index += `- [[${p.path}]] — ${p.fm.title}: ${p.fm.summary}\n`
  }
  const other = pages.filter((p) => p.path.includes('/') && !GROUPS.some(([g]) => g && p.path.startsWith(g)))
  if (other.length) {
    index += `\n## Egyéb\n\n`
    for (const p of other) index += `- [[${p.path}]] — ${p.fm.title}: ${p.fm.summary}\n`
  }
  await vault.storage.writeText(`${DIRS.wiki}/index.md`, index)

  const changes = (await vault.changes()).slice(-200).reverse()
  let log = `# Változásnapló\n\n_Generált fájl. Visszavonás: wiki_revert a sorszámmal._\n\n| # | időpont | oldal | művelet | verzió | mi változott |\n|---|---|---|---|---|---|\n`
  for (const c of changes) {
    log += `| ${c.seq} | ${c.at.slice(0, 16).replace('T', ' ')} | ${c.path} | ${c.action} | ${c.fromVersion ?? '–'} → ${c.toVersion ?? '–'} | ${c.logEntry.replace(/\|/g, '/').replace(/\n/g, ' ')} |\n`
  }
  await vault.storage.writeText(`${DIRS.wiki}/log.md`, log)
}

// ---------- olvasás ----------
export async function readPage(vault: Vault, p: string, version?: number): Promise<string> {
  if (GENERATED.has(p)) {
    const raw = await vault.storage.readText(`${DIRS.wiki}/${p}`)
    if (raw === null) throw new UserError(`Nincs ilyen oldal: ${p}`)
    return raw
  }
  const page = version !== undefined ? await vault.readVersion(p, version) : await vault.readPage(p)
  if (!page) throw new UserError(version !== undefined ? `Nincs ${version}. verzió: ${p}` : `Nincs ilyen oldal: ${p}`)
  return serializePage(page)
}

// ---------- keresés ----------
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export async function search(vault: Vault, query: string, limit = 10) {
  const terms = normalize(query).split(/[^a-z0-9]+/).filter((t) => t.length > 1)
  if (!terms.length) throw new UserError('Üres keresés.')
  const hits: { kind: 'page' | 'source'; ref: string; title: string; score: number; snippet: string }[] = []
  const score = (text: string, weight: number) => {
    const n = normalize(text)
    return terms.reduce((acc, t) => acc + (n.split(t).length - 1) * weight, 0)
  }
  for (const p of await vault.listPages()) {
    const s = score(p.fm.title, 5) + score(p.fm.summary, 3) + score(p.body, 1)
    if (s > 0) hits.push({ kind: 'page', ref: p.path, title: p.fm.title, score: s, snippet: snippet(p.body, terms) })
  }
  for (const src of await vault.sources()) {
    const pages = await vault.sourceText(src.id)
    pages.forEach((text, i) => {
      const s = score(text, 1)
      if (s > 0) hits.push({ kind: 'source', ref: `${src.id} p.${i + 1}`, title: src.fileName, score: s * 0.8, snippet: snippet(text, terms) })
    })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

function snippet(text: string, terms: string[]): string {
  const n = normalize(text)
  const at = Math.min(...terms.map((t) => n.indexOf(t)).filter((i) => i >= 0))
  const from = Math.max(0, at - 80)
  return text.slice(from, from + 220).replace(/\s+/g, ' ').trim()
}

// ---------- változások és visszavonás ----------
export async function listChanges(vault: Vault, opts: { since?: number; path?: string; limit?: number } = {}) {
  let all = await vault.changes()
  if (opts.since !== undefined) all = all.filter((c) => c.seq > opts.since!)
  if (opts.path) all = all.filter((c) => c.path === opts.path)
  return all.slice(-(opts.limit ?? 50)).reverse()
}

export type MoveInput = { moves: { from: string; to: string }[]; logEntry: string }

/** Ezekre rögzített útvonalon hivatkozik a motor vagy az interjú. */
const fixedPath = (p: string) => p === 'overview.md' || p === 'timeline.md' || p.startsWith('profile/')
const area = (p: string) => (/^(labs|sources)\//.exec(p)?.[1] ?? '')

/** Oldalak áthelyezése: a rájuk mutató hivatkozások is átíródnak. Mindent vagy semmit, és oldalanként visszavonható. */
export async function movePages(vault: Vault, input: MoveInput, revertOf?: number): Promise<{ moved: ChangeEntry[]; linksUpdated: string[] }> {
  if (!Array.isArray(input.moves) || !input.moves.length) throw new UserError('A move bemenete: {"moves": [{"from": "...", "to": "..."}], "logEntry": "..."}')
  if (!input.logEntry?.trim()) throw new UserError('A logEntry kötelező: egy mondat arról, miért kerül át.')
  const pages = await vault.listPages()
  const byPath = new Map(pages.map((p) => [p.path, p]))
  const target = new Map<string, string>()
  const errors: string[] = []
  for (const { from, to } of input.moves) {
    const why = !byPath.has(from) ? 'nincs ilyen oldal'
      : typeof to !== 'string' || !PATH_RE.test(to) || GENERATED.has(to) ? `érvénytelen új útvonal: ${to}`
        : byPath.has(to) || [...target.values()].includes(to) ? `a cél már foglalt: ${to}`
          : target.has(from) ? 'kétszer szerepel'
            : fixedPath(from) || fixedPath(to) ? 'az áttekintés, az idővonal és a profile/ oldalai nem helyezhetők át'
              : area(from) !== area(to) ? 'laborérték csak a labs/, lelet csak a sources/ alatt lehet, más oda nem kerülhet'
                : null
    if (why) errors.push(`${from}: ${why}`)
    else target.set(from, to)
  }
  if (errors.length) throw new UserError(`Semmi sem változott. Hibák:\n- ${errors.join('\n- ')}`)

  const relink = (body: string) => body.replace(/\[\[([^\]|#]+)(?=[\]|#])/g, (m, t: string) => (target.has(t.trim()) ? `[[${target.get(t.trim())}` : m))
  const history = await vault.changes()
  const moved: ChangeEntry[] = []
  const linksUpdated: string[] = []
  for (const page of pages) {
    const to = target.get(page.path)
    const body = relink(page.body)
    if (!to && body === page.body) continue
    const path = to ?? page.path
    // az új helyen korábban is lehetett oldal: annak a megőrzött verzióit nem írjuk felül
    const version = Math.max(page.fm.version, ...history.filter((c) => c.path === path).flatMap((c) => [c.fromVersion ?? 0, c.toVersion ?? 0])) + 1
    await vault.snapshot(page)
    await vault.writePage({ path, body, fm: { ...page.fm, version } })
    if (to) await vault.deletePage(page.path)
    const entry = await vault.appendChange({
      path, action: to ? 'move' : 'update', fromVersion: page.fm.version, toVersion: version, sourceIds: [...new Set(page.fm.sources.map((s) => s.id))],
      logEntry: to ? `${input.logEntry.trim()} (${page.path} → ${to})` : `Hivatkozás követése áthelyezés után: ${input.logEntry.trim()}`,
      ...(to ? { movedFrom: page.path } : {}), ...(to && revertOf ? { revertOf } : {}),
    })
    if (to) moved.push(entry)
    else linksUpdated.push(path)
  }
  await vault.saveSources((await vault.sources()).map((s) => ({ ...s, pagesWritten: [...new Set(s.pagesWritten.map((p) => target.get(p) ?? p))] })))
  await regenerate(vault)
  return { moved, linksUpdated }
}

export async function revert(vault: Vault, seq: number, reason: string): Promise<ChangeEntry> {
  const change = (await vault.changes()).find((c) => c.seq === seq)
  if (!change) throw new UserError(`Nincs ${seq}. számú változás.`)
  if (change.action === 'move') {
    const back = await movePages(vault, { moves: [{ from: change.path, to: change.movedFrom! }], logEntry: `Visszavonás (#${seq}): ${reason}` }, seq)
    return back.moved[0]
  }
  const current = await vault.readPage(change.path)
  const currentVersion = current?.fm.version ?? null
  if (currentVersion !== change.toVersion) {
    throw new UserError(`Az oldal azóta tovább változott (most ${currentVersion ?? 'törölve'}, a változás ${change.toVersion ?? 'törlés'} volt). Előbb a későbbi változásokat vond vissza, vagy javítsd kézzel.`)
  }
  const logEntry = `Visszavonás (#${seq}): ${reason}`
  let entry: ChangeEntry
  if (change.fromVersion === null) {
    // a változás létrehozta az oldalt → visszavonás = törlés (a tartalom a verziók között megmarad)
    await vault.snapshot(current!)
    await vault.deletePage(change.path)
    entry = await vault.appendChange({ path: change.path, action: 'delete', fromVersion: currentVersion, toVersion: null, sourceIds: [], logEntry, revertOf: seq })
  } else {
    const old = await vault.readVersion(change.path, change.fromVersion)
    if (!old) throw new UserError(`A ${change.fromVersion}. verzió nem található.`)
    const history = (await vault.changes()).filter((c) => c.path === change.path)
    const nextVersion = Math.max(0, ...history.flatMap((c) => [c.fromVersion ?? 0, c.toVersion ?? 0])) + 1
    if (current) await vault.snapshot(current)
    const restored: WikiPage = { path: change.path, body: old.body, fm: { ...old.fm, version: nextVersion, updated: new Date().toISOString() } }
    await vault.writePage(restored)
    entry = await vault.appendChange({ path: change.path, action: 'revert', fromVersion: currentVersion, toVersion: nextVersion, sourceIds: [...new Set(old.fm.sources.map((s) => s.id))], logEntry, revertOf: seq })
  }
  await regenerate(vault)
  return entry
}

// ---------- ellenőrzés (lint) és lefedettség ----------
export type LintIssue = { type: string; path?: string; source?: string; detail: string }

export async function lint(vault: Vault) {
  const pages = await vault.listPages()
  await vault.rebuildManifest(pages)
  const sources = await vault.sources()
  const registry = new Map(sources.map((s) => [s.id, s]))
  const paths = new Set(pages.map((p) => p.path))
  const inbound = new Map<string, number>()
  const issues: LintIssue[] = []
  const cited = new Set<string>()

  for (const p of pages) {
    if (!NO_SOURCE_NEEDED.has(p.path) && p.fm.sources.length === 0) issues.push({ type: 'forras-nelkul', path: p.path, detail: 'Az oldalnak nincs forrása.' })
    for (const ref of p.fm.sources) {
      cited.add(ref.id)
      if (!registry.has(ref.id)) issues.push({ type: 'ismeretlen-forras', path: p.path, source: ref.id, detail: `Ismeretlen forrás: ${ref.id}` })
    }
    if (p.fm.type === 'source' && !(p.fm.source_date && DATE_RE.test(p.fm.source_date))) {
      issues.push({ type: 'hianyzo-datum', path: p.path, detail: 'Forrásoldalon hiányzik a source_date.' })
    }
    for (const m of p.body.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)) {
      const target = m[1].trim()
      if (paths.has(target)) inbound.set(target, (inbound.get(target) ?? 0) + 1)
      else if (!GENERATED.has(target)) issues.push({ type: 'hibas-link', path: p.path, detail: `Nem létező oldalra mutat: [[${target}]]` })
    }
    if (p.path.startsWith('labs/')) {
      const unsorted = unsortedTableRow(p.body)
      if (unsorted) issues.push({ type: 'rendezetlen-tabla', path: p.path, detail: `A mérések nincsenek dátum szerint rendezve (${unsorted}). Írd újra a szakaszt replaceSection-nel.` })
    }
    if (p.body.includes('⚠️')) issues.push({ type: 'bizonytalan', path: p.path, detail: 'Az oldalon ⚠️ jelölés van (bizonytalan olvasat vagy ellentmondás).' })
  }
  for (const p of pages) {
    if (['overview.md', 'timeline.md'].includes(p.path) || /^(profile|analyses)\//.test(p.path)) continue
    if (!inbound.get(p.path)) issues.push({ type: 'arva-oldal', path: p.path, detail: 'Egyetlen oldal sem hivatkozik rá ([[...]]).' })
  }
  // almappa főoldal nélkül: a tartalomban és a nézegető menüjében csak az ékezet nélküli mappanév látszana
  const known = new Set(GROUPS.map(([prefix]) => prefix.replace(/\/$/, '')))
  const dirs = new Set(pages.flatMap((p) => p.path.split('/').slice(0, -1).map((_, i, segs) => segs.slice(0, i + 1).join('/'))))
  for (const dir of dirs) {
    if (known.has(dir) || [`${dir}.md`, `${dir}/index.md`, `${dir}/attekintes.md`, `${dir}/overview.md`].some((f) => paths.has(f))) continue
    issues.push({ type: 'mappa-fooldal-nelkul', path: `${dir}.md`, detail: `A(z) ${dir}/ mappának nincs főoldala. Hozd létre ezen az útvonalon, beszédes címmel és rövid összefoglalóval.` })
  }
  for (const s of sources) {
    if (s.status === 'done' && !cited.has(s.id)) issues.push({ type: 'nem-hivatkozott-forras', source: s.id, detail: `${s.fileName}: feldolgozottnak jelölt, de egy oldal sem hivatkozik rá.` })
    if (s.lowTextPages.length) issues.push({ type: 'szkennelt-oldal', source: s.id, detail: `${s.fileName}: gyenge szövegű oldalak: ${s.lowTextPages.join(', ')}` })
  }
  return { issues, coverage: coverage(sources, pages.length) }
}

export function coverage(sources: SourceEntry[], pageCount: number) {
  const by = (st: string) => sources.filter((s) => s.status === st).length
  return {
    pages: pageCount, sources: sources.length,
    done: by('done'), inbox: by('inbox'), processing: by('processing'), reprocess: by('reprocess'),
    ratio: sources.length ? Math.round((by('done') / sources.length) * 100) / 100 : 1,
  }
}

function unsortedTableRow(body: string): string | null {
  let prev: string | null = null
  let inTable = false
  for (const line of body.split('\n')) {
    if (!line.trim().startsWith('|')) { inTable = false; prev = null; continue }
    const first = line.split('|')[1]?.trim() ?? ''
    if (/^-+$/.test(first.replace(/:/g, ''))) { inTable = true; continue }
    if (!inTable) continue
    const m = /(\d{4})[-.](\d{2})[-.](\d{2})/.exec(first)
    if (!m) continue
    const d = `${m[1]}-${m[2]}-${m[3]}`
    if (prev && d < prev) return `${prev} után ${d}`
    prev = d
  }
  return null
}

// ---------- export nyomtatható HTML-be ----------
export async function exportHtml(vault: Vault, pagePaths: string[], title: string): Promise<{ path: string; link: string }> {
  const registry = new Map((await vault.sources()).map((s) => [s.id, s]))
  let html = ''
  const used = new Map<string, SourceEntry>()
  for (const p of pagePaths) {
    const page = await vault.readPage(p)
    if (!page) throw new UserError(`Nincs ilyen oldal: ${p}`)
    const body = page.body.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, label?: string) => label ?? target.replace(/\.md$/, ''))
    html += `<section>${await marked.parse(body)}</section>`
    for (const ref of page.fm.sources) { const s = registry.get(ref.id); if (s) used.set(s.id, s) }
  }
  const sourcesHtml = [...used.values()]
    .map((s) => `<li><code>${s.id}</code> — ${escapeHtml(s.fileName)}${s.occasion ? ` (${escapeHtml(s.occasion)})` : ''}</li>`).join('')
  const doc = `<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:780px;margin:24px auto;padding:0 16px;color:#222}
table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #bbb;padding:3px 8px;text-align:left}
h1{font-size:22px}h2{font-size:17px;margin-top:20px}footer{margin-top:28px;font-size:12px;color:#555}
@media print{body{margin:0}}</style></head><body><h1>${escapeHtml(title)}</h1>${html}
<footer><p>Források:</p><ul>${sourcesHtml}</ul><p>Készült: ${new Date().toISOString().slice(0, 10)}, EXAI Egészség asszisztens. Nem orvosi dokumentum; az eredeti leletek az irányadók.</p></footer></body></html>`
  const key = `${DIRS.exports}/${new Date().toISOString().slice(0, 10)}-${normalize(title).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'export'}.html`
  await vault.storage.writeText(key, doc)
  return { path: key, link: await vault.storage.linkFor(key) }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}
