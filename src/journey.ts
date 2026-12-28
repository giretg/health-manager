import { promises as fs } from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { Vault, UserError, type SourceEntry } from './vault.js'
import { addNote, dropItems, extractPages, kindOf, MAX_FILE_BYTES } from './sources.js'
import { coverage, normalize } from './wiki.js'
import { refreshViewer } from './viewer.js'

/**
 * A felhasználó útja: leletek → feldolgozás → intake interjú → használat.
 * Minden állapot a wiki mappában van, ezért egy új beszélgetés is onnan folytatja,
 * ahol az előző abbahagyta.
 */

// ---------- lelettípus és dátum becslése (csak sorrendhez, tényként nem használható) ----------
export type DocGuess = { kind: 'zarojelentes' | 'labor' | 'kepalkoto' | 'ambulans' | 'egyeb'; date: string | null; medical: boolean }

const KINDS: [DocGuess['kind'], RegExp][] = [
  ['zarojelentes', /zarojelentes|korhazi osszefoglalo/],
  ['kepalkoto', /ultrahang|rontgen|\bmri\b|\bct\b|mammograf|kepalkoto/],
  ['labor', /laborator|laborlelet|referencia ?tartomany|referencia ?ertek|verkep/],
  ['ambulans', /ambulans|szakrendel|vizit|kezelolap/],
]
const MEDICAL = [/\blelet/, /ambulans/, /zarojelentes/, /laborator/, /\btaj\b/, /\bbno\b/, /referencia/, /diagnozis/, /paciens|\bbeteg/, /anamnezis/, /szakrendel/, /\beeszt\b/, /korhaz|klinika/]

export function guessDocument(pages: string[], fileName: string, today = new Date()): DocGuess {
  const text = normalize(`${fileName.replace(/[_-]+/g, ' ')}\n${pages.slice(0, 2).join('\n')}`)
  const kind = KINDS.find(([, re]) => re.test(text))?.[0] ?? 'egyeb'
  const max = today.toISOString().slice(0, 10)
  const dates = [...`${fileName}\n${pages.slice(0, 2).join('\n')}`.matchAll(/(?<!\d)((?:19|20)\d{2})[.\-/ ]{1,2}(\d{1,2})[.\-/ ]{1,2}(\d{1,2})(?!\d)/g)]
    .filter(([, , m, d]) => +m >= 1 && +m <= 12 && +d >= 1 && +d <= 31)
    .map(([, y, m, d]) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
    .filter((d) => d <= max)
    .sort()
  return { kind, date: dates.at(-1) ?? null, medical: MEDICAL.filter((re) => re.test(text)).length >= 2 }
}

// ---------- leletek keresése egy mappában (pl. Letöltések) ----------
export type Candidate = { path: string; likely: boolean; kind: DocGuess['kind']; date: string | null; alreadyImported: boolean; note?: string }

const MAX_CANDIDATES = 2000
const MAX_DEPTH = 3

export async function findCandidates(vault: Vault, dirs: string[]): Promise<Candidate[]> {
  const known = new Set((await vault.sources()).map((s) => s.sha256))
  const files: string[] = []
  const walk = async (dir: string, depth: number) => {
    let entries
    try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { throw new UserError(`A mappa nem olvasható: ${dir}`) }
    for (const e of entries) {
      if (e.name.startsWith('.') || files.length >= MAX_CANDIDATES) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (depth < MAX_DEPTH && path.resolve(full) !== path.resolve(vault.root)) await walk(full, depth + 1).catch(() => undefined)
      } else if (kindOf(e.name) === 'pdf') files.push(full)
    }
  }
  for (const dir of dirs) await walk(path.resolve(dir), 1)
  const out: Candidate[] = []
  for (const file of files) {
    const base = { path: file, likely: false, kind: 'egyeb' as const, date: null, alreadyImported: false }
    try {
      if ((await fs.stat(file)).size > MAX_FILE_BYTES) { out.push({ ...base, note: 'túl nagy fájl' }); continue }
      const bytes = await fs.readFile(file)
      const alreadyImported = known.has(crypto.createHash('sha256').update(bytes).digest('hex'))
      const pages = await extractPages('pdf', bytes)
      const g = guessDocument(pages, path.basename(file))
      const scanned = pages.every((p) => p.replace(/\s+/g, '').length < 40)
      out.push({ path: file, likely: g.medical, kind: g.kind, date: g.date, alreadyImported, ...(scanned ? { note: 'szkennelt, a tartalma nem látszik: kérdezd meg a felhasználót' } : {}) })
    } catch {
      out.push({ ...base, note: 'nem olvasható PDF' })
    }
  }
  return out
}

// ---------- feldolgozási sor ----------
const PRIORITY_PER_KIND = 5

export type QueueItem = { id: string; fileName: string; kind: DocGuess['kind']; date: string | null; pages: number; status: string }

/** Félbehagyott és újrafeldolgozandó, majd a legfrissebb zárójelentések és laborok, végül a többi, újabbtól a régebbi felé. */
export async function queue(vault: Vault): Promise<QueueItem[]> {
  const items: QueueItem[] = []
  for (const s of await vault.sources()) {
    if (s.status === 'done' || s.kind === 'human_note') continue
    const g = guessDocument(await vault.sourceText(s.id), s.fileName)
    items.push({ id: s.id, fileName: s.fileName, kind: g.kind, date: g.date, pages: s.pageCount, status: s.status })
  }
  const byDate = (a: QueueItem, b: QueueItem) => (b.date ?? '').localeCompare(a.date ?? '')
  const started = items.filter((i) => i.status !== 'inbox')
  const fresh = items.filter((i) => i.status === 'inbox').sort(byDate)
  const first = (['zarojelentes', 'labor'] as const).flatMap((k) => fresh.filter((i) => i.kind === k).slice(0, PRIORITY_PER_KIND)).sort(byDate)
  return [...started, ...first, ...fresh.filter((i) => !first.includes(i))]
}

// ---------- intake interjú ----------
export const INTERVIEW_TOPICS = [
  { key: 'alapadatok', title: 'Alapadatok', page: 'profile/alapadatok.md', ask: 'életkor, nem, magasság, testsúly (változott-e mostanában), foglalkozás, kivel él' },
  { key: 'panaszok', title: 'Mostani panaszok', page: 'profile/panaszok.md', ask: 'mi zavarja most, mióta, mi rontja vagy enyhíti, volt-e vele orvosnál' },
  { key: 'betegsegek', title: 'Betegségek, műtétek, kórházi kezelések', page: 'profile/betegsegek.md', ask: 'a leletekből ismertek megerősítése, ami hiányzik, balesetek, terhességek, ha releváns' },
  { key: 'gyogyszerek', title: 'Gyógyszerek és étrend-kiegészítők', page: 'profile/gyogyszerek.md', ask: 'mit szed ténylegesen, adag, mióta, mit hagyott el és miért; vény nélküliek, vitaminok' },
  { key: 'allergiak', title: 'Allergia, gyógyszerérzékenység', page: 'profile/allergiak.md', ask: 'gyógyszer, étel, pollen, rovarcsípés, kontrasztanyag; mi történt pontosan' },
  { key: 'csalad', title: 'Családi kórtörténet', page: 'profile/csalad.md', ask: 'szülők, testvérek, nagyszülők: szív- és érbetegség, cukorbetegség, daganat, stroke, pszichiátriai betegség; hány évesen' },
  { key: 'eletmod', title: 'Életmód', page: 'profile/eletmod.md', ask: 'dohányzás, alkohol, egyéb szerek, mozgás, étkezés, alvás, képernyő- és ülőmunka' },
  { key: 'lelki', title: 'Lelki állapot, stressz', page: 'profile/lelki-allapot.md', ask: 'hangulat, szorongás, tartós feszültség, támasz; kíméletesen' },
  { key: 'szuresek', title: 'Oltások és szűrések', page: 'profile/szuresek.md', ask: 'utolsó labor, vérnyomás, fogászat, szem, bőr, életkor szerinti szűrések, oltások' },
  { key: 'celok', title: 'Célok', page: 'profile/celok.md', ask: 'miben segítsen az asszisztens, mit szeretne elérni fél év múlva, közelgő orvosi időpontok' },
] as const

export type TopicStatus = 'open' | 'partial' | 'done' | 'skipped'
type InterviewState = Record<string, { status: TopicStatus; at: string; noteIds: string[] }>
const INTERVIEW = '.healthwiki/interview.json'

async function interviewState(vault: Vault): Promise<InterviewState> {
  return JSON.parse((await vault.storage.readText(INTERVIEW)) ?? '{}') as InterviewState
}

export async function interview(vault: Vault) {
  const state = await interviewState(vault)
  const topics = INTERVIEW_TOPICS.map((t) => ({ ...t, status: (state[t.key]?.status ?? 'open') as TopicStatus, at: state[t.key]?.at, noteIds: state[t.key]?.noteIds ?? [] }))
  return { topics, next: topics.find((t) => t.status === 'partial' || t.status === 'open')?.key ?? null }
}

export async function saveInterview(vault: Vault, input: { topic: string; status: TopicStatus; answers?: string }, today = new Date()) {
  const topic = INTERVIEW_TOPICS.find((t) => t.key === input.topic)
  if (!topic) throw new UserError(`Ismeretlen témakör: ${input.topic}. Lehetséges: ${INTERVIEW_TOPICS.map((t) => t.key).join(', ')}`)
  if (!['partial', 'done', 'skipped'].includes(input.status)) throw new UserError('A status partial, done vagy skipped lehet.')
  const answers = input.answers?.trim()
  if (!answers && input.status !== 'skipped') throw new UserError('Az answers kötelező: a felhasználó válaszai, ahogy elmondta.')
  const note = answers ? await addNote(vault, answers, `${today.toISOString().slice(0, 10)} intake interjú: ${topic.title}`) : null
  const state = await interviewState(vault)
  state[topic.key] = { status: input.status, at: today.toISOString(), noteIds: [...(state[topic.key]?.noteIds ?? []), ...(note ? [note.id] : [])] }
  await vault.storage.writeText(INTERVIEW, JSON.stringify(state, null, 2) + '\n')
  return {
    topic: topic.key, status: input.status,
    ...(note ? { sourceId: note.id, writePage: topic.page, hint: 'Írd meg vagy frissítsd ezt az oldalt a write paranccsal (type: profile, sources: a sourceId), sourceId és final:true megadásával.' } : {}),
    next: (await interview(vault)).next,
  }
}

// ---------- állandó utasítás ----------
/** A skillek leírása alapján a Claude dönti el, mikor használja a plugint. Ez a szöveg a felhasználó saját beállításaiban biztosabbá teszi. */
export const STANDING_INSTRUCTION = 'Ha az egészségemről, tünetemről, leletemről, laborértékemről, gyógyszeremről vagy életmódomról van szó, mindig az EXAI Egészség asszisztens plugint használd, és a válasz előtt nézd meg a tudásbázisomat, akkor is, ha nem kérem külön.'
const SETUP = '.healthwiki/setup.json'

/** Kiadja a szöveget, és megjegyzi, hogy a felhasználó megkapta: magunktól csak egyszer ajánljuk fel. */
export async function standingInstruction(vault: Vault, today = new Date()) {
  await vault.storage.writeText(SETUP, JSON.stringify({ instructionOffered: today.toISOString() }, null, 2) + '\n')
  return {
    text: STANDING_INSTRUCTION,
    where: 'Claude: bal alul a monogram → Settings → Your Claude (régebbi felületen: Account) → Instructions (régebbi felületen: Instructions for Claude)',
  }
}

// ---------- hol tart a felhasználó ----------
/** Ennyi feldolgozott lelet után már érdemes interjúzni; a többi közben készül el. */
const ENOUGH_FOR_INTERVIEW = 8

export async function status(vault: Vault) {
  const sources = await vault.sources()
  const documents = sources.filter((s: SourceEntry) => s.kind !== 'human_note')
  const done = documents.filter((s) => s.status === 'done').length
  const waiting = (await dropItems(vault)).length
  const iv = await interview(vault)
  const interviewOpen = iv.next !== null
  const pending = documents.length - done
  const unwrittenNotes = sources.filter((s) => s.kind === 'human_note' && s.status !== 'done').map((s) => s.id)
  const stage = !documents.length && !waiting && !iv.topics.some((t) => t.status !== 'open') ? 'leletek'
    : (waiting || pending) && done < ENOUGH_FOR_INTERVIEW ? 'feldolgozas'
      : interviewOpen ? 'interju' : 'hasznalat'
  const next = {
    leletek: 'Még nincs lelet: segíts letölteni a teljes leletkészletet (inditas skill).',
    feldolgozas: 'Dolgozd fel a következő adagot (feldolgozas skill), a queue parancs sorrendjében.',
    interju: `Folytasd az intake interjút, következő témakör: ${iv.next} (interju skill).`,
    hasznalat: 'Az asszisztens használatra kész: kérdés, orvosi felkészítő, életmódprogram, dashboard, wiki nézegető.',
  }[stage]
  return {
    folder: vault.root, stage, next,
    documents: { total: documents.length, done, pending, waitingInDropFolder: waiting },
    interview: { closed: iv.topics.filter((t) => t.status === 'done' || t.status === 'skipped').length, total: iv.topics.length, next: iv.next },
    ...(unwrittenNotes.length ? { unwrittenNotes } : {}),
    ...((await vault.storage.exists(SETUP)) ? {} : { setup: { todo: 'Egyszer ajánld fel az állandó utasítást, hogy egészségügyi kérdésnél mindig te válaszolj (alap skill, standing-instruction parancs).' } }),
    viewer: await refreshViewer(vault),
    coverage: coverage(sources, (await vault.pageMeta()).length),
  }
}
