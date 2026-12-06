import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { createApp } from '../src/remote/app.js'
import type { GoogleAuth } from '../src/remote/google.js'
import { DriveStorage } from '../src/drive-storage.js'
import { FakeDrive } from './fake-drive.js'

/** Hamis Google: az engedélykód = az e-mail-cím, a frissítő token = "rt-" + e-mail. */
class FakeGoogle implements GoogleAuth {
  lastState = ''
  authUrl(state: string, redirectUri: string) { this.lastState = state; return `https://accounts.example/auth?state=${encodeURIComponent(state)}&redirect_uri=${encodeURIComponent(redirectUri)}` }
  async exchangeCode(code: string) { return { refreshToken: `rt-${code}`, email: code } }
  async accessToken(rt: string) { return rt === 'rt-anna@example.com' ? 'jo-token' : 'mas-token' }
}

const drive = new FakeDrive()
const google = new FakeGoogle()
/** Valószerű, változó késleltetés, hogy a párhuzamos kérések tényleg összefésülődjenek. */
const slowFetch = async (input: string, init: RequestInit = {}) => {
  await new Promise((r) => setTimeout(r, Math.random() * 4))
  return drive.fetch(input, init)
}
let server: Server
let base = ''

before(async () => {
  const app = createApp(
    { publicUrl: 'http://localhost', tokenKey: crypto.randomBytes(32).toString('base64'), allowedEmails: ['anna@example.com'] },
    { google, storageFor: (rt) => new DriveStorage(() => google.accessToken(rt), { fetch: slowFetch }) },
  )
  await new Promise<void>((resolve) => { server = app.listen(0, () => resolve()) })
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => new Promise<void>((resolve) => server.close(() => resolve())))

// A publicUrl a fenti helyőrző; a tesztben a kéréseket közvetlenül a portra küldjük.
const get = (path: string, init: RequestInit = {}) => fetch(base + path, { redirect: 'manual', ...init })

async function login(email: string) {
  const reg = await (await get('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) })).json() as { client_id: string }
  assert.ok(reg.client_id.length > 20)
  const verifier = crypto.randomBytes(32).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const auth = await get(`/authorize?${new URLSearchParams({ response_type: 'code', client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz' })}`)
  assert.equal(auth.status, 302)
  assert.match(auth.headers.get('location')!, /^https:\/\/accounts\.example\/auth/)
  const cb = await get(`/oauth/google/callback?${new URLSearchParams({ code: email, state: google.lastState })}`)
  assert.equal(cb.status, 302)
  const back = new URL(cb.headers.get('location')!)
  return { reg, verifier, back }
}

test('OAuth: metaadat, regisztráció, Google-bejelentkezés, PKCE, token, frissítés', async () => {
  const meta = await (await get('/.well-known/oauth-protected-resource/mcp')).json() as { resource: string }
  assert.match(meta.resource, /\/mcp$/)
  const unauth = await get('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
  assert.equal(unauth.status, 401)
  assert.match(unauth.headers.get('www-authenticate') ?? '', /resource_metadata/)

  const { reg, verifier, back } = await login('anna@example.com')
  assert.equal(back.searchParams.get('state'), 'xyz')
  const code = back.searchParams.get('code')!
  const tokenReq = (v: string) => get('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: v, client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }) })
  assert.equal((await tokenReq('rossz-verifier-rossz-verifier-rossz-verifier-12')).status, 400)
  const tok = await (await tokenReq(verifier)).json() as { access_token: string; refresh_token: string }
  assert.ok(tok.access_token && tok.refresh_token)
  // ugyanaz a kód másodszor nem jó
  assert.equal((await tokenReq(verifier)).status, 400)
  const ref = await get('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: reg.client_id }) })
  assert.equal(ref.status, 200)
})

test('az engedélykód és a frissítő token a kiadott klienshez kötött', async () => {
  const { reg, verifier, back } = await login('anna@example.com')
  const other = await (await get('/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Masik', token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) })).json() as { client_id: string }
  const form = (clientId: string) => new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: verifier, client_id: clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback' })
  assert.equal((await get('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(other.client_id) })).status, 400)
  const tok = await (await get('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(reg.client_id) })).json() as { refresh_token: string }
  const refresh = (clientId: string) => get('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: clientId }) })
  assert.equal((await refresh(other.client_id)).status, 400)
  assert.equal((await refresh(reg.client_id)).status, 200)
})

test('nem engedélyezett Google-fiók: access_denied a kliensnek', async () => {
  const { back } = await login('idegen@example.com')
  assert.equal(back.searchParams.get('error'), 'access_denied')
  assert.equal(back.searchParams.get('code'), null)
})

async function accessToken() {
  const { reg, verifier, back } = await login('anna@example.com')
  const tok = await (await get('/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, code_verifier: verifier, client_id: reg.client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback' }) })).json() as { access_token: string }
  return tok.access_token
}

async function rpc(token: string, method: string, params: object = {}, id = 1) {
  const res = await get('/mcp', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })
  assert.equal(res.status, 200, await res.clone().text())
  return (await res.json()) as { result: { content?: { text: string }[]; tools?: { name: string }[]; isError?: boolean } }
}

test('MCP a felhasználó Drive-ján + feltöltő oldal', async () => {
  const token = await accessToken()
  const init = await rpc(token, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teszt', version: '0' } })
  assert.ok(init.result)
  const tools = await rpc(token, 'tools/list')
  assert.ok(tools.result.tools!.some((t) => t.name === 'wiki_write'))
  const status = await rpc(token, 'tools/call', { name: 'wiki_status', arguments: {} })
  assert.match(status.result.content![0].text, /Google Drive: Egészség-wiki/)
  assert.match(status.result.content![0].text, /feltoltes/)
  const local = await rpc(token, 'tools/call', { name: 'source_import', arguments: { paths: ['/etc'] } })
  assert.equal(local.result.isError, true)

  // feltöltő oldal: bejelentkezés sütivel
  const page = await get('/feltoltes')
  assert.equal(page.status, 302)
  const loginCookie = page.headers.get('set-cookie')!.split(';')[0]
  assert.match(loginCookie, /^hw_login=/)
  const cbUrl = `/oauth/google/callback?${new URLSearchParams({ code: 'anna@example.com', state: google.lastState })}`
  // login CSRF ellen: a böngészőhöz kötött süti nélkül a visszahívás elutasítva
  assert.equal((await get(cbUrl)).status, 400)
  assert.equal((await get(cbUrl, { headers: { cookie: 'hw_login=masik-bongeszo' } })).status, 400)
  const cb = await get(cbUrl, { headers: { cookie: loginCookie } })
  assert.equal(cb.status, 302)
  const cookie = cb.headers.getSetCookie().find((c) => c.startsWith('hw_session='))!.split(';')[0]
  assert.equal((await get('/feltoltes', { headers: { cookie } })).status, 200)
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage().drawText('HbA1c 6.1 % (4.0-5.6) H  Semmelweis Egyetem Laboratoriumi Medicina Intezet 2025-02-11', { x: 20, y: 700, size: 9, font })
  const pdf = Buffer.from(await doc.save())
  assert.equal((await get('/feltoltes/fajl?nev=lelet.pdf', { method: 'POST', headers: { cookie }, body: pdf })).status, 403) // X-HW nélkül
  const up = await (await get('/feltoltes/fajl?nev=lelet.pdf', { method: 'POST', headers: { cookie, 'X-HW': '1', 'Content-Type': 'application/octet-stream' }, body: pdf })).json() as { imported: { id: string }[] }
  assert.equal(up.imported.length, 1)

  // párhuzamos feltöltések: egyik nyilvántartás-bejegyzés sem veszhet el
  const pdfs = await Promise.all([1, 2, 3, 4, 5].map(async (i) => {
    const d = await PDFDocument.create()
    const f = await d.embedFont(StandardFonts.Helvetica)
    d.addPage().drawText(`Vercukor ${i}.${i} mmol/l  2025-03-0${i}  Szent Janos Korhaz Laboratorium`, { x: 20, y: 700, size: 9, font: f })
    return Buffer.from(await d.save())
  }))
  const ups = await Promise.all(pdfs.map(async (b, i) => (await (await get(`/feltoltes/fajl?nev=lelet-${i}.pdf`, { method: 'POST', headers: { cookie, 'X-HW': '1', 'Content-Type': 'application/octet-stream' }, body: b })).json()) as { imported: { id: string }[] }))
  assert.equal(ups.flatMap((u) => u.imported).length, 5)

  const list = await rpc(token, 'tools/call', { name: 'source_list', arguments: { status: 'inbox' } })
  assert.match(list.result.content![0].text, new RegExp(up.imported[0].id))
  for (const u of ups) assert.match(list.result.content![0].text, new RegExp(u.imported[0].id))
  const read = await rpc(token, 'tools/call', { name: 'source_read', arguments: { id: up.imported[0].id } })
  assert.match(read.result.content![0].text, /HbA1c 6\.1/)
})
