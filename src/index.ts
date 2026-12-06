import { appendFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { Vault } from './vault.js'
import { FsStorage } from './storage.js'
import { createServer } from './server.js'

// Régebbi beépített Node-futtatókörnyezetekhez (a PDF-olvasó újabb API-kat használ).
const req = createRequire(import.meta.url)
const proc = process as unknown as { getBuiltinModule?: (id: string) => unknown }
if (typeof proc.getBuiltinModule !== 'function') proc.getBuiltinModule = (id: string) => req(id.replace(/^node:/, ''))
const P = Promise as unknown as { withResolvers?: () => unknown }
if (typeof P.withResolvers !== 'function') {
  P.withResolvers = () => {
    let resolve!: (v: unknown) => void, reject!: (e: unknown) => void
    const promise = new Promise((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
}

/** Hibanapló: stderr-re (Claude Desktop naplója) és egy ideiglenes fájlba is. */
export const ERROR_LOG = path.join(os.tmpdir(), 'egeszseg-wiki-hiba.log')
function logError(where: string, err: unknown) {
  const line = `${new Date().toISOString()} [${where}] node ${process.version} ${err instanceof Error ? err.stack : String(err)}\n`
  process.stderr.write(line)
  try { appendFileSync(ERROR_LOG, line) } catch { /* nincs írható ideiglenes mappa */ }
}
process.on('uncaughtException', (err) => logError('uncaughtException', err))
process.on('unhandledRejection', (err) => logError('unhandledRejection', err))

try {
  const vault = new Vault(new FsStorage(Vault.defaultRoot()))
  const server = await createServer(vault)
  await server.connect(new StdioServerTransport())
  process.stderr.write(`egeszseg-wiki ${process.version} fut, mappa: ${vault.root}\n`)
} catch (err) {
  logError('indulás', err)
  process.exitCode = 1
}
