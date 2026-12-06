import crypto from 'node:crypto'

/**
 * Lepecsételt (AES-256-GCM) tokenek. A szerver semmit sem tárol: a Google frissítő
 * token és a többi állapot titkosítva utazik a kiadott tokenekben. A `purpose` a
 * hitelesített kiegészítő adat, így egy hozzáférési token nem használható pl.
 * engedélykódként.
 */
export class Sealer {
  private readonly key: Buffer

  constructor(keyBase64: string) {
    const key = Buffer.from(keyBase64, 'base64')
    if (key.length !== 32) throw new Error('TOKEN_KEY: 32 bájtos, base64 kódolt kulcs kell (openssl rand -base64 32)')
    this.key = key
  }

  seal(purpose: string, payload: object, ttlSeconds?: number): string {
    const body: Record<string, unknown> = { ...payload }
    if (ttlSeconds) body.exp = Math.floor(Date.now() / 1000) + ttlSeconds
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv)
    cipher.setAAD(Buffer.from(purpose))
    const enc = Buffer.concat([cipher.update(JSON.stringify(body), 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64url')
  }

  open<T extends object>(purpose: string, token: string | undefined | null): (T & { exp?: number }) | null {
    if (!token) return null
    try {
      const raw = Buffer.from(token, 'base64url')
      if (raw.length < 29) return null
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12))
      decipher.setAAD(Buffer.from(purpose))
      decipher.setAuthTag(raw.subarray(12, 28))
      const json = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
      const body = JSON.parse(json) as T & { exp?: number }
      if (body.exp && body.exp < Math.floor(Date.now() / 1000)) return null
      return body
    } catch {
      return null
    }
  }
}
