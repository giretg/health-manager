import crypto from 'node:crypto'

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file'

/** A Google-bejelentkezés: a tesztekben egy hamis megvalósítás áll a helyén. */
export interface GoogleAuth {
  authUrl(state: string, redirectUri: string): string
  exchangeCode(code: string, redirectUri: string): Promise<{ refreshToken: string; email: string }>
  accessToken(refreshToken: string): Promise<string>
}

export class GoogleAuthError extends Error {}

export class RealGoogleAuth implements GoogleAuth {
  private cache = new Map<string, { token: string; exp: number }>()

  constructor(private readonly clientId: string, private readonly clientSecret: string) {}

  authUrl(state: string, redirectUri: string): string {
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: `openid email ${DRIVE_FILE_SCOPE}`,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    })}`
  }

  private async token(params: Record<string, string>) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.clientId, client_secret: this.clientSecret, ...params }),
    })
    const body = (await res.json().catch(() => ({}))) as Record<string, string | number>
    if (!res.ok) throw new GoogleAuthError(`Google token hiba: ${body.error ?? res.status} ${body.error_description ?? ''}`.trim())
    return body
  }

  async exchangeCode(code: string, redirectUri: string) {
    const body = await this.token({ code, redirect_uri: redirectUri, grant_type: 'authorization_code' })
    if (!String(body.scope ?? '').split(' ').includes(DRIVE_FILE_SCOPE)) {
      throw new GoogleAuthError('A Google Drive-hozzáférés nincs engedélyezve. Jelentkezz be újra, és pipáld be a Drive-hozzáférést.')
    }
    if (!body.refresh_token) throw new GoogleAuthError('A Google nem adott frissítő tokent. Vond vissza a hozzáférést a Google-fiókodban, és jelentkezz be újra.')
    const email = emailFromIdToken(String(body.id_token ?? ''))
    const exp = Date.now() + (Number(body.expires_in ?? 3600) - 60) * 1000
    this.cache.set(hash(String(body.refresh_token)), { token: String(body.access_token), exp })
    return { refreshToken: String(body.refresh_token), email }
  }

  async accessToken(refreshToken: string): Promise<string> {
    const key = hash(refreshToken)
    const hit = this.cache.get(key)
    if (hit && hit.exp > Date.now()) return hit.token
    const body = await this.token({ refresh_token: refreshToken, grant_type: 'refresh_token' })
    const token = String(body.access_token)
    this.cache.set(key, { token, exp: Date.now() + (Number(body.expires_in ?? 3600) - 60) * 1000 })
    if (this.cache.size > 5000) this.cache.delete(this.cache.keys().next().value!)
    return token
  }
}

/** Az id_token közvetlenül a Google-tól jön TLS-en, ezért elég a tartalmát kiolvasni. */
export function emailFromIdToken(idToken: string): string {
  try {
    const payload = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8')) as { email?: string; email_verified?: boolean }
    if (payload.email && payload.email_verified !== false) return payload.email.toLowerCase()
  } catch { /* lent kezeljük */ }
  throw new GoogleAuthError('A Google nem adta meg az e-mail-címet.')
}

function hash(s: string) { return crypto.createHash('sha256').update(s).digest('base64url') }
