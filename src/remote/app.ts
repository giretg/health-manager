import express, { type Request, type Response, type NextFunction } from 'express'
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js'
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import crypto from 'node:crypto'
import { Sealer } from './crypto.js'
import { StatelessOAuthProvider, type GState } from './oauth.js'
import type { GoogleAuth } from './google.js'
import type { Storage } from '../storage.js'
import { DriveStorage } from '../drive-storage.js'
import { Vault } from '../vault.js'
import { createServer } from '../server.js'
import { importSources, MAX_FILE_BYTES, type ImportResult } from '../sources.js'
import { landingPage, uploadPage, errorPage } from './pages.js'

export type RemoteConfig = {
  publicUrl: string
  tokenKey: string
  /** Kisbetűs e-mail-címek; üresen bárki beléphet, ha allowAnyAccount igaz. */
  allowedEmails: string[]
  allowAnyAccount?: boolean
  picker?: { apiKey: string; appId: string; clientId: string }
}

export type RemoteDeps = {
  google: GoogleAuth
  /** A felhasználó tárolója a Google frissítő token alapján (tesztben hamis Drive). */
  storageFor?: (refreshToken: string) => Storage
}

const SESSION_COOKIE = 'hw_session'
const SESSION_TTL = 12 * 3600
const LOGIN_COOKIE = 'hw_login'
const LOGIN_TTL = 900

export function createApp(config: RemoteConfig, deps: RemoteDeps) {
  const base = config.publicUrl.replace(/\/$/, '')
  const sealer = new Sealer(config.tokenKey)
  const callbackUrl = `${base}/oauth/google/callback`
  const uploadUrl = `${base}/feltoltes`
  const isAllowed = (email: string) => config.allowAnyAccount || config.allowedEmails.includes(email.toLowerCase())
  const provider = new StatelessOAuthProvider(sealer, deps.google, callbackUrl, isAllowed)
  const storageFor = deps.storageFor ?? ((rt: string) => new DriveStorage(() => deps.google.accessToken(rt)))
  const mcpUrl = new URL(`${base}/mcp`)
  const lock = new UserLock()

  const app = express()
  app.set('trust proxy', 1)
  app.disable('x-powered-by')

  // Napló: csak módszer, útvonal, állapot, időtartam; tartalom és token soha.
  app.use((req, res, next) => {
    const start = Date.now()
    res.on('finish', () => console.log(JSON.stringify({ m: req.method, p: req.path, s: res.statusCode, ms: Date.now() - start })))
    next()
  })

  app.get('/healthz', (_req, res) => { res.json({ ok: true }) })
  app.get('/', (_req, res) => { res.type('html').send(landingPage(mcpUrl.href, uploadUrl)) })

  app.use(mcpAuthRouter({
    provider,
    issuerUrl: new URL(base),
    resourceServerUrl: mcpUrl,
    resourceName: 'Egészség-wiki',
    scopesSupported: [],
    clientRegistrationOptions: { clientIdGeneration: false },
  }))

  // ---------- Google visszahívás (MCP-bejelentkezés és a feltöltő oldal is) ----------
  app.get('/oauth/google/callback', async (req, res) => {
    const state = sealer.open<GState>('gstate', String(req.query.state ?? ''))
    if (!state) { res.status(400).type('html').send(errorPage('A bejelentkezés lejárt vagy érvénytelen. Kezdd újra.')); return }
    // A feltöltő oldal bejelentkezése ahhoz a böngészőhöz kötött, amelyik elindította (login CSRF ellen).
    if (state.k === 'web') {
      const nonce = readCookie(req, LOGIN_COOKIE)
      res.clearCookie(LOGIN_COOKIE, { path: '/oauth/google/callback' })
      if (!nonce || !safeEqual(nonce, state.n)) {
        res.status(400).type('html').send(errorPage('A bejelentkezést nem ebből a böngészőből indították. Nyisd meg újra a feltöltő oldalt.')); return
      }
    }
    if (req.query.error || !req.query.code) {
      if (state.k === 'mcp') { res.redirect(withParams(state.ru, { error: 'access_denied', state: state.st })); return }
      res.status(400).type('html').send(errorPage('A Google-bejelentkezés megszakadt.')); return
    }
    try {
      const { refreshToken, email } = await deps.google.exchangeCode(String(req.query.code), callbackUrl)
      if (!isAllowed(email)) {
        const msg = `A(z) ${email} fiók nem használhatja ezt a szervert. A szerver üzemeltetője az ALLOWED_EMAILS beállításban engedélyezheti.`
        if (state.k === 'mcp') { res.redirect(withParams(state.ru, { error: 'access_denied', error_description: msg, state: state.st })); return }
        res.status(403).type('html').send(errorPage(msg)); return
      }
      if (state.k === 'mcp') {
        res.redirect(withParams(state.ru, { code: provider.issueCode(state, refreshToken, email), state: state.st }))
        return
      }
      res.cookie(SESSION_COOKIE, sealer.seal('web', { rt: refreshToken, em: email }, SESSION_TTL), {
        httpOnly: true, secure: base.startsWith('https://'), sameSite: 'lax', maxAge: SESSION_TTL * 1000, path: '/',
      })
      res.redirect('/feltoltes')
    } catch (err) {
      res.status(400).type('html').send(errorPage((err as Error).message))
    }
  })

  // ---------- MCP végpont ----------
  const bearer = requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) })
  app.post('/mcp', bearer, express.json({ limit: '8mb' }), async (req: Request, res: Response) => {
    const rt = String(req.auth?.extra?.rt ?? '')
    const email = String(req.auth?.extra?.email ?? '')
    // Egy felhasználó kérései sorban futnak, és mindegyik friss tárolót kap: így két párhuzamos
    // hívás nem írja felül egymás nyilvántartás-módosítását (sources.json, changes.jsonl, pages.json).
    await lock.run(email, async () => {
      const vault = new Vault(storageFor(rt))
      const server = await createServer(vault, { mode: 'remote', uploadUrl })
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      const done = new Promise<void>((resolve) => res.on('close', resolve))
      res.on('close', () => { void transport.close(); void server.close() })
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
      await done
    })
  })
  app.all('/mcp', (_req, res) => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Csak POST támogatott (állapot nélküli szerver).' }, id: null })
  })

  // ---------- Feltöltő oldal ----------
  type Session = { rt: string; em: string }
  const session = (req: Request): Session | null => sealer.open<Session>('web', readCookie(req, SESSION_COOKIE))
  const requireSession = (req: Request, res: Response, next: NextFunction) => {
    const s = session(req)
    if (!s || !isAllowed(s.em)) { res.status(401).json({ error: 'Jelentkezz be újra.' }); return }
    // Más oldalról küldött űrlapok ellen: a saját oldalunk ezt a fejlécet küldi.
    if (req.method !== 'GET' && req.get('X-HW') !== '1') { res.status(403).json({ error: 'Érvénytelen kérés.' }); return }
    res.locals.session = s
    next()
  }

  app.get('/feltoltes', (req, res) => {
    const s = session(req)
    if (!s || !isAllowed(s.em)) {
      const n = crypto.randomBytes(18).toString('base64url')
      res.cookie(LOGIN_COOKIE, n, {
        httpOnly: true, secure: base.startsWith('https://'), sameSite: 'lax', maxAge: LOGIN_TTL * 1000, path: '/oauth/google/callback',
      })
      res.redirect(deps.google.authUrl(sealer.seal('gstate', { k: 'web', n } satisfies GState, LOGIN_TTL), callbackUrl))
      return
    }
    res.type('html').send(uploadPage(s.em, config.picker))
  })

  app.post('/feltoltes/fajl', requireSession, express.raw({ type: '*/*', limit: MAX_FILE_BYTES }), async (req, res) => {
    const name = String(req.query.nev ?? '').replace(/[\\/]/g, '_').slice(0, 200)
    if (!name || !Buffer.isBuffer(req.body) || !req.body.length) { res.status(400).json({ error: 'Hiányzó fájl.' }); return }
    const s = res.locals.session as Session
    try {
      const data = req.body as Buffer
      const result = await lock.run(s.em, async () => {
        const vault = new Vault(storageFor(s.rt))
        await vault.init()
        return importSources(vault, [{ name, read: async () => data }])
      })
      res.json(result)
    } catch (err) { res.status(500).json({ error: (err as Error).message }) }
  })

  app.post('/feltoltes/drive', requireSession, express.json(), async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? (req.body.ids as unknown[]).map(String).slice(0, 200) : []
    if (!ids.length) { res.status(400).json({ error: 'Nincs kiválasztott fájl.' }); return }
    const s = res.locals.session as Session
    if (!(storageFor(s.rt) instanceof DriveStorage)) { res.status(400).json({ error: 'A Drive-választó csak Google Drive tárolóval működik.' }); return }
    try {
      const total = await lock.run(s.em, async () => {
        const storage = storageFor(s.rt) as DriveStorage
        const vault = new Vault(storage)
        await vault.init()
        const total: ImportResult = { imported: [], duplicates: [], skipped: [] }
        for (const id of ids) {
          const picked = await storage.readPicked(id)
          const r = await importSources(vault, [{ name: picked.name, read: async () => picked.data }])
          total.imported.push(...r.imported); total.duplicates.push(...r.duplicates); total.skipped.push(...r.skipped)
        }
        return total
      })
      res.json(total)
    } catch (err) { res.status(500).json({ error: (err as Error).message }) }
  })

  /** Rövid életű Google-token a böngészőbeli Drive-választóhoz. */
  app.post('/feltoltes/token', requireSession, async (_req, res) => {
    try { res.json({ token: await deps.google.accessToken((res.locals.session as Session).rt) }) }
    catch (err) { res.status(401).json({ error: (err as Error).message }) }
  })

  app.get('/kijelentkezes', (_req, res) => { res.clearCookie(SESSION_COOKIE, { path: '/' }); res.redirect('/') })

  return app
}

/** Felhasználónkénti sorba állítás egy példányon belül (a telepítés egy példányt engedélyez). */
export class UserLock {
  private tails = new Map<string, Promise<unknown>>()
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve()
    const next = prev.catch(() => undefined).then(fn)
    const tail = next.catch(() => undefined)
    this.tails.set(key, tail)
    try { return await next } finally { if (this.tails.get(key) === tail) this.tails.delete(key) }
  }
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && crypto.timingSafeEqual(x, y)
}

function withParams(url: string, params: Record<string, string | undefined>): string {
  const u = new URL(url)
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v)
  return u.href
}

function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return null
}
