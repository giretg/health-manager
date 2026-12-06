import type { Response } from 'express'
import type { OAuthServerProvider, AuthorizationParams } from '@modelcontextprotocol/sdk/server/auth/provider.js'
import type { OAuthRegisteredClientsStore } from '@modelcontextprotocol/sdk/server/auth/clients.js'
import type { OAuthClientInformationFull, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js'
import { InvalidGrantError, InvalidTokenError } from '@modelcontextprotocol/sdk/server/auth/errors.js'
import { Sealer } from './crypto.js'
import type { GoogleAuth } from './google.js'

export const ACCESS_TTL = 3600
export const REFRESH_TTL = 90 * 24 * 3600
const CODE_TTL = 300
const STATE_TTL = 900

export type GState =
  | { k: 'mcp'; cid: string; ru: string; cc: string; st?: string; res?: string }
  | { k: 'web'; n: string }
type CodePayload = { cid: string; ru: string; cc: string; rt: string; em: string; res?: string }
export type TokenPayload = { cid: string; rt: string; em: string }

/**
 * Állapot nélküli OAuth-szerver a Claude (és más MCP-kliensek) felé. A kliensregisztráció,
 * az engedélykód és a tokenek mind lepecsételt adatok; a felhasználót a Google-bejelentkezés
 * azonosítja, és a Google frissítő tokenje a kiadott tokenekben utazik.
 */
export class StatelessOAuthProvider implements OAuthServerProvider {
  /**
   * Felhasznált engedélykódok. Csak egy példányon belül érvényes, ezért a telepítő szkript
   * egyetlen Cloud Run példányt engedélyez; a kód ezen felül PKCE-hez kötött és 5 percig él.
   */
  private usedCodes = new Map<string, number>()

  constructor(
    private readonly sealer: Sealer,
    private readonly google: GoogleAuth,
    private readonly callbackUrl: string,
    readonly isAllowed: (email: string) => boolean,
  ) {}

  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: (clientId: string) => {
        // A lepecsételt adatban nincs benne a client_id (a pecsét maga az azonosító), ezért visszatesszük.
        const info = this.sealer.open<Omit<OAuthClientInformationFull, 'client_id'>>('client', clientId)
        return info ? { ...info, client_id: clientId } : undefined
      },
      registerClient: (client: Omit<OAuthClientInformationFull, 'client_id' | 'client_id_issued_at'>) => {
        const issuedAt = Math.floor(Date.now() / 1000)
        const clientId = this.sealer.seal('client', { ...client, client_id_issued_at: issuedAt })
        return { ...client, client_id: clientId, client_id_issued_at: issuedAt }
      },
    }
  }

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const state: GState = { k: 'mcp', cid: client.client_id, ru: params.redirectUri, cc: params.codeChallenge, st: params.state, res: params.resource?.href }
    res.redirect(this.google.authUrl(this.sealer.seal('gstate', state, STATE_TTL), this.callbackUrl))
  }

  /** A Google visszahívása után: saját engedélykód a kliensnek. */
  issueCode(state: Extract<GState, { k: 'mcp' }>, refreshToken: string, email: string): string {
    const payload: CodePayload = { cid: state.cid, ru: state.ru, cc: state.cc, rt: refreshToken, em: email, res: state.res }
    return this.sealer.seal('code', payload, CODE_TTL)
  }

  private openCode(client: OAuthClientInformationFull, code: string): CodePayload {
    const p = this.sealer.open<CodePayload>('code', code)
    if (!p || p.cid !== client.client_id) throw new InvalidGrantError('Érvénytelen vagy lejárt engedélykód')
    return p
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    return this.openCode(client, code).cc
  }

  async exchangeAuthorizationCode(client: OAuthClientInformationFull, code: string, _verifier?: string, redirectUri?: string): Promise<OAuthTokens> {
    const p = this.openCode(client, code)
    if (redirectUri && redirectUri !== p.ru) throw new InvalidGrantError('Az átirányítási cím nem egyezik')
    const now = Date.now()
    for (const [c, exp] of this.usedCodes) if (exp < now) this.usedCodes.delete(c)
    if (this.usedCodes.has(code)) throw new InvalidGrantError('Az engedélykódot már felhasználták')
    this.usedCodes.set(code, now + CODE_TTL * 1000)
    return this.issueTokens({ cid: p.cid, rt: p.rt, em: p.em })
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string): Promise<OAuthTokens> {
    const p = this.sealer.open<TokenPayload>('refresh', refreshToken)
    if (!p || p.cid !== client.client_id) throw new InvalidGrantError('Érvénytelen vagy lejárt frissítő token')
    if (!this.isAllowed(p.em)) throw new InvalidGrantError('Ez a fiók nem használhatja ezt a szervert')
    return this.issueTokens({ cid: p.cid, rt: p.rt, em: p.em })
  }

  private issueTokens(p: TokenPayload): OAuthTokens {
    return {
      access_token: this.sealer.seal('access', p, ACCESS_TTL),
      token_type: 'bearer',
      expires_in: ACCESS_TTL,
      refresh_token: this.sealer.seal('refresh', p, REFRESH_TTL),
    }
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const p = this.sealer.open<TokenPayload>('access', token)
    if (!p) throw new InvalidTokenError('Érvénytelen vagy lejárt token')
    if (!this.isAllowed(p.em)) throw new InvalidTokenError('Ez a fiók nem használhatja ezt a szervert')
    return { token, clientId: p.cid, scopes: [], expiresAt: p.exp, extra: { rt: p.rt, email: p.em } }
  }
}
