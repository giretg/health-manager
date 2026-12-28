import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { Marked } from 'marked'
import { DIRS, UserError, type SourceEntry, type Vault, type WikiPage } from './vault.js'
import { escapeHtml } from './wiki.js'
import { measurements } from './measurements.js'

/**
 * Wiki nézegető: a teljes wiki egyetlen, önálló HTML-oldalban, amely nem tölt be semmit kívülről.
 * A kinézet a viewer.html sablonban van; itt csak az adat áll össze hozzá, ezért minden
 * felhasználónál ugyanaz az oldal készül, és a tartalmat nem a modell írja újra.
 */
declare const __VIEWER_TEMPLATE__: string | undefined
const template = () => (typeof __VIEWER_TEMPLATE__ !== 'undefined' ? __VIEWER_TEMPLATE__ : (['viewer.html', 'viewer-fonts.css'] as const).map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).reduce((html, css) => html.replace('/*__FONTS__*/', () => css)))

/** A felhasználó döntése az artifactról. Itt marad meg, hogy a frissítéskor se kelljen újra kérdezni, és a takarás se vesszen el. */
export type ViewerSettings = {
  /** Kért-e privát artifactot; amíg nem döntött, nincs megadva. */
  artifact?: boolean
  url?: string
  /** Az artifactban kitakarandó szövegek (név, lakcím). */
  hide?: string[]
  /** Már szóba hoztuk az artifactot, de nem döntött: magunktól ne kérdezzük újra. */
  asked?: boolean
  /** Az elkészített fájlok állapota (lásd currentState). */
  built?: string
  /** Az artifactként feltöltött oldal állapota. */
  published?: string
}
const SETTINGS = `${DIRS.meta}/viewer.json`
/** A tudásbázis főmappájában, hogy a felhasználó rögtön lássa. */
const LOCAL = 'wiki-nezegeto.html'
/** A 0.3.2-ig itt volt: a régi példányt eltávolítjuk, hogy ne maradjon elavult másolat. */
const FORMER_LOCAL = `${DIRS.exports}/wiki-nezegeto.html`
const ARTIFACT = `${DIRS.exports}/wiki-nezegeto-artifact.html`

async function settings(vault: Vault): Promise<ViewerSettings> {
  return JSON.parse((await vault.storage.readText(SETTINGS)) ?? '{}') as ViewerSettings
}

export async function saveViewerSettings(vault: Vault, input: Pick<ViewerSettings, 'artifact' | 'url' | 'hide' | 'asked'>): Promise<void> {
  if (input.artifact !== undefined && typeof input.artifact !== 'boolean') throw new UserError('Az artifact true vagy false lehet.')
  if (input.asked !== undefined && typeof input.asked !== 'boolean') throw new UserError('Az asked true vagy false lehet.')
  if (input.url !== undefined && !/^https:\/\//.test(input.url)) throw new UserError('Az url https:// címmel kezdődjön.')
  if (input.hide !== undefined && !(Array.isArray(input.hide) && input.hide.every((h) => typeof h === 'string'))) throw new UserError('A hide szövegek listája legyen.')
  const next: ViewerSettings = { ...(await settings(vault)), ...Object.fromEntries((['artifact', 'url', 'hide', 'asked'] as const).filter((k) => input[k] !== undefined).map((k) => [k, input[k]])) }
  if (next.artifact && !next.hide?.some((h) => h.trim())) throw new UserError('Artifacthoz add meg a hide mezőben, mit kell kitakarni: a felhasználó neve, ahogy a leleteken szerepel, és a lakcíme.')
  // a cím mentése jelzi, hogy a legutóbb elkészített oldal fel van töltve
  if (input.url !== undefined) next.published = next.built
  await save(vault, next)
}

const save = (vault: Vault, s: ViewerSettings) => vault.storage.writeText(SETTINGS, JSON.stringify(s, null, 2) + '\n')

/** Mindaz, amitől az oldal más lenne: a wiki változásai, a várakozó leletek száma, a sablon (a plugin frissítése is) és az artifact beállításai. */
async function currentState(vault: Vault, s: ViewerSettings): Promise<string> {
  const documents = (await vault.sources()).filter((d) => d.kind !== 'human_note')
  const parts = [(await vault.changes()).at(-1)?.seq ?? 0, documents.length, documents.filter((d) => d.status === 'done').length, template(), s.artifact ?? null, s.hide ?? []]
  return crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)
}

/**
 * A nézegető magától készül: amint van oldal a wikiben, elkészül, és minden változás után frissül.
 * A `todo` az, ami a gépen kívül marad, tehát a beszélgetést vivő modell dolga.
 */
export async function refreshViewer(vault: Vault, now = new Date()) {
  let s = await settings(vault)
  let updated = false
  if (!(await vault.pageMeta()).length) return { ready: false }
  try {
    const files = [LOCAL, ...(s.artifact ? [ARTIFACT] : [])]
    if (s.built !== (await currentState(vault, s)) || (await Promise.all(files.map((f) => vault.storage.exists(f)))).includes(false)) {
      await buildViewer(vault, now)
      updated = true
      s = await settings(vault)
    }
  } catch (e) {
    // a nézegető hibája nem teheti sikertelenné azt a műveletet, amely után készül
    return { ready: false, error: `A nézegető nem frissült: ${(e as Error).message}` }
  }
  const file = await vault.storage.linkFor(LOCAL)
  const todo = s.artifact ? (!s.url ? 'A felhasználó kérte az artifactot, de még nincs feltöltve: a munka végén készítsd el (nezegeto skill).'
    : s.published !== s.built ? 'Az artifact elavult: a munka végén frissítsd kérdés nélkül (nezegeto skill).' : undefined)
    : s.artifact === undefined && !s.asked ? 'Új a felhasználónak: a munka végén mondd el, hogy elkészült a nézegető, és egyszer kérdezd meg az artifactot (nezegeto skill).' : undefined
  return {
    ready: true, ...(updated ? { updated } : {}), file, link: pathToFileURL(file).href,
    ...(s.artifact ? { artifactFile: await vault.storage.linkFor(ARTIFACT) } : {}),
    ...(s.artifact && s.url ? { url: s.url } : {}),
    ...(todo ? { todo } : {}),
  }
}

/** Az oldal horgonya a nézegetőben: labs/hba1c.md → labs--hba1c */
export const slug = (p: string) => p.replace(/\.md$/, '').replace(/\//g, '--')

const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/
// A címke és a szám közé sortörés, táblázatcella vagy a TAJ feloldása is kerülhet.
const TAJ = /\bTAJ\D{0,80}?(\d{3})[\s.-]?(\d{3})[\s.-]?(\d{3})(?!\d)/gi

const literal = (s: string) => s.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')

/** Ami az artifactból kimarad: a fájlnevek (gyakran név van bennük), a bárhol megtalált TAJ-számok és a felhasználó által megadott szövegek. */
async function redactions(vault: Vault, sources: SourceEntry[], pages: WikiPage[], hide: string[]): Promise<RegExp[]> {
  const names = sources.filter((s) => s.kind !== 'human_note').flatMap((s) => [s.fileName, s.storedAs].flatMap((f) => {
    const stem = f.replace(/\.[^.]+$/, '')
    // kiterjesztés nélkül csak az egyedi név: a „labor” vagy egy puszta dátum a szövegben is előfordul
    return stem.length >= 8 && /[_\d]/.test(stem) && /\p{L}{3}/u.test(stem) ? [f, stem] : [f]
  }))
  const tajs = new Set<string>()
  const texts = [...pages.map((p) => `${p.fm.title}\n${p.fm.summary}\n${p.body}`)]
  for (const s of sources) texts.push((await vault.sourceText(s.id)).join('\n'))
  for (const t of texts) for (const [, a, b, c] of t.matchAll(TAJ)) tajs.add(`(?<!\\d)${a}[\\s.-]?${b}[\\s.-]?${c}(?!\\d)`)
  const strings = [...new Set([...names, ...hide.map((h) => h.trim())])].filter((h) => h.length > 1).sort((a, b) => b.length - a.length)
  // ragozva is: Béla → Bélával, Bélának
  const inflected = (h: string) => literal(h).replace(/[ae]$/i, (c) => (c.toLowerCase() === 'a' ? '[aá]' : '[eé]'))
  return [...tajs, ...strings.map(inflected)].map((re) => new RegExp(re, 'giu'))
}

/** Markdown → HTML. A leletből származó szöveg nem megbízható: nyers HTML, kép és nem webes hivatkozás nem jut át. */
function renderer(titles: Map<string, string>) {
  return new Marked({
    extensions: [{
      name: 'wikilink', level: 'inline',
      start: (src: string) => src.indexOf('[['),
      tokenizer(src: string) {
        const m = new RegExp(`^${LINK.source}`).exec(src)
        return m ? { type: 'wikilink', raw: m[0], target: m[1].trim(), label: m[2]?.trim() } : undefined
      },
      renderer(t) {
        const title = titles.get(t.target)
        const label = escapeHtml(t.label ?? title ?? t.target.replace(/\.md$/, ''))
        return title === undefined ? label : `<a href="#${escapeHtml(slug(t.target))}">${label}</a>`
      },
    }],
    renderer: {
      html: (t) => escapeHtml(t.text),
      image: (t) => escapeHtml(t.text),
      link(t) {
        const text = this.parser.parseInline(t.tokens)
        return /^https?:\/\//i.test(t.href) ? `<a href="${escapeHtml(t.href)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text
      },
    },
  })
}

/** Mindig elkészül a saját példány; ha a felhasználó kérte, az artifactnak szánt is. */
export async function buildViewer(vault: Vault, now = new Date()): Promise<void> {
  const s = await settings(vault)
  const built = await currentState(vault, s)
  await render(vault, {}, now)
  if (s.artifact) await render(vault, { artifact: true, hide: s.hide }, now)
  if (await vault.storage.exists(FORMER_LOCAL)) await vault.storage.remove(FORMER_LOCAL)
  await save(vault, { ...s, built })
}

/** Az artifact változatban nincs TAJ-szám, eredeti fájlnév és a gépen lévő fájlokra mutató hivatkozás. */
async function render(vault: Vault, opts: { artifact?: boolean; hide?: string[] }, now: Date) {
  const pages = await vault.listPages()
  const sources = await vault.sources()
  const hidden = opts.artifact ? await redactions(vault, sources, pages, opts.hide ?? []) : []
  const clean = (s: string) => hidden.reduce((t, re) => t.replace(re, '•••'), s)

  const titles = new Map(pages.map((p) => [p.path, clean(String(p.fm.title ?? p.path))]))
  const md = renderer(titles)
  const labs = new Map((await measurements(vault)).map((l) => [l.path, l.measurements]))
  const backlinks = new Map<string, Set<string>>()
  for (const p of pages) {
    for (const [, target] of p.body.matchAll(new RegExp(LINK, 'g'))) {
      const t = target.trim()
      if (t !== p.path && titles.has(t)) backlinks.set(t, (backlinks.get(t) ?? new Set()).add(slug(p.path)))
    }
  }
  const sourcePage = new Map<string, { id: string; date?: string }>()
  for (const p of pages) if (p.fm.type === 'source') for (const s of p.fm.sources) if (!sourcePage.has(s.id)) sourcePage.set(s.id, { id: slug(p.path), date: p.fm.source_date })

  const used = new Set(pages.flatMap((p) => p.fm.sources.map((s) => s.id)))
  const source = (s: SourceEntry) => ({
    note: s.kind === 'human_note' || undefined,
    label: s.kind === 'human_note' ? clean(s.occasion ?? 'Feljegyzés') : opts.artifact ? 'Eredeti lelet' : s.fileName,
    page: sourcePage.get(s.id)?.id,
    file: opts.artifact ? undefined : `${DIRS.sources}/${encodeURIComponent(s.storedAs)}`,
  })
  const documents = sources.filter((s) => s.kind !== 'human_note')
  const data = {
    created: now.toISOString(),
    documents: documents.length,
    pending: documents.filter((s) => s.status !== 'done').length,
    sources: Object.fromEntries(sources.filter((s) => used.has(s.id)).map((s) => [s.id, source(s)])),
    pages: pages.map((p) => ({
      id: slug(p.path), path: p.path.replace(/\.md$/, ''), title: titles.get(p.path), summary: clean(String(p.fm.summary ?? '')),
      date: p.fm.type === 'source' ? p.fm.source_date : undefined, updated: p.fm.updated,
      html: md.parse(clean(p.body)) as string,
      sources: p.fm.sources.map((s) => [s.id, s.page]),
      back: [...(backlinks.get(p.path) ?? [])],
      labs: labs.get(p.path),
    })),
  }
  const html = template().replace('__ADAT__', () => JSON.stringify(data).replace(/</g, '\\u003c'))
  await vault.storage.writeText(opts.artifact ? ARTIFACT : LOCAL, html)
}
