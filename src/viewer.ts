import { readFileSync } from 'node:fs'
import { Marked } from 'marked'
import { DIRS, UserError, type SourceEntry, type Vault } from './vault.js'
import { escapeHtml } from './wiki.js'
import { measurements } from './measurements.js'

/**
 * Wiki nézegető: a teljes wiki egyetlen, önálló HTML-oldalban, amely nem tölt be semmit kívülről.
 * A kinézet a viewer.html sablonban van; itt csak az adat áll össze hozzá, ezért minden
 * felhasználónál ugyanaz az oldal készül, és a tartalmat nem a modell írja újra.
 */
declare const __VIEWER_TEMPLATE__: string | undefined
const template = () => (typeof __VIEWER_TEMPLATE__ !== 'undefined' ? __VIEWER_TEMPLATE__ : readFileSync(new URL('./viewer.html', import.meta.url), 'utf8'))

/** A felhasználó döntése az artifactról. Itt marad meg, hogy a frissítéskor se kelljen újra kérdezni, és a takarás se vesszen el. */
export type ViewerSettings = {
  /** Kért-e privát artifactot; amíg nem döntött, nincs megadva. */
  artifact?: boolean
  url?: string
  /** Az artifactban kitakarandó szövegek (név, lakcím). */
  hide?: string[]
  /** A legutóbbi elkészített nézegetőben lévő utolsó változás sorszáma. */
  builtSeq?: number
}
const SETTINGS = `${DIRS.meta}/viewer.json`

async function settings(vault: Vault): Promise<ViewerSettings> {
  return JSON.parse((await vault.storage.readText(SETTINGS)) ?? '{}') as ViewerSettings
}

export async function saveViewerSettings(vault: Vault, input: Pick<ViewerSettings, 'artifact' | 'url' | 'hide'>): Promise<ViewerSettings> {
  if (input.artifact !== undefined && typeof input.artifact !== 'boolean') throw new UserError('Az artifact true vagy false lehet.')
  if (input.url !== undefined && !/^https:\/\//.test(input.url)) throw new UserError('Az url https:// címmel kezdődjön.')
  if (input.hide !== undefined && !(Array.isArray(input.hide) && input.hide.every((h) => typeof h === 'string'))) throw new UserError('A hide szövegek listája legyen.')
  const next = { ...(await settings(vault)), ...Object.fromEntries((['artifact', 'url', 'hide'] as const).filter((k) => input[k] !== undefined).map((k) => [k, input[k]])) }
  if (next.artifact && !next.hide?.some((h) => h.trim())) throw new UserError('Artifacthoz add meg a hide mezőben, mit kell kitakarni: a felhasználó neve, ahogy a leleteken szerepel, és a lakcíme.')
  await vault.storage.writeText(SETTINGS, JSON.stringify(next, null, 2) + '\n')
  return next
}

const lastSeq = async (vault: Vault) => (await vault.changes()).at(-1)?.seq ?? 0

export async function viewerStatus(vault: Vault) {
  const s = await settings(vault)
  return { upToDate: s.builtSeq === (await lastSeq(vault)), artifact: s.artifact ?? 'még nem kérdeztük meg', ...(s.url ? { url: s.url } : {}) }
}

/** Az oldal horgonya a nézegetőben: labs/hba1c.md → labs--hba1c */
export const slug = (p: string) => p.replace(/\.md$/, '').replace(/\//g, '--')

const LINK = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/
const TAJ = /(TAJ[^\d\n]{0,25})\d{3}[ .-]?\d{3}[ .-]?\d{3}(?!\d)/gi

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
export async function buildViewer(vault: Vault, now = new Date()) {
  const s = await settings(vault)
  const builtSeq = await lastSeq(vault)
  const local = await render(vault, {}, now)
  const artifact = s.artifact ? { ...(await render(vault, { artifact: true, hide: s.hide }, now)), url: s.url } : undefined
  await vault.storage.writeText(SETTINGS, JSON.stringify({ ...s, builtSeq }, null, 2) + '\n')
  return { local, artifact: artifact ?? (s.artifact === false ? 'nem kérte' : 'még nem kérdeztük meg') }
}

/** Az artifact változatban nincs TAJ-szám, eredeti fájlnév és a gépen lévő fájlokra mutató hivatkozás. */
async function render(vault: Vault, opts: { artifact?: boolean; hide?: string[] }, now: Date) {
  const pages = await vault.listPages()
  const sources = await vault.sources()
  const hide = (opts.hide ?? []).map((h) => h.trim()).filter((h) => h.length > 1)
    .map((h) => new RegExp(h.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'giu'))
  const clean = (s: string) => hide.reduce((t, re) => t.replace(re, '•••'), opts.artifact ? s.replace(TAJ, '$1•••') : s)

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
    file: opts.artifact ? undefined : `../${DIRS.sources}/${encodeURIComponent(s.storedAs)}`,
  })
  const documents = sources.filter((s) => s.kind !== 'human_note')
  const data = {
    created: now.toISOString(),
    documents: documents.length,
    pending: documents.filter((s) => s.status !== 'done').length,
    sources: Object.fromEntries(sources.filter((s) => used.has(s.id)).map((s) => [s.id, source(s)])),
    pages: pages.map((p) => ({
      id: slug(p.path), title: titles.get(p.path), summary: clean(String(p.fm.summary ?? '')),
      date: p.fm.type === 'source' ? p.fm.source_date : undefined, updated: p.fm.updated,
      html: md.parse(clean(p.body)) as string,
      sources: p.fm.sources.map((s) => [s.id, s.page]),
      back: [...(backlinks.get(p.path) ?? [])],
      labs: labs.get(p.path),
    })),
  }
  const html = template().replace('__ADAT__', () => JSON.stringify(data).replace(/</g, '\\u003c'))
  const key = `${DIRS.exports}/${opts.artifact ? 'wiki-nezegeto-artifact' : 'wiki-nezegeto'}.html`
  await vault.storage.writeText(key, html)
  return { path: key, link: await vault.storage.linkFor(key), pages: pages.length, bytes: Buffer.byteLength(html) }
}
