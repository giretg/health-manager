import { createRequire } from 'node:module'

// Régebbi Node-futtatókörnyezetekhez (a PDF-olvasó újabb API-kat használ).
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
