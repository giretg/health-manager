/** Memóriabeli Google Drive a DriveStorage teszteléséhez: csak az általa használt végpontok. */
type File = { id: string; name: string; mimeType: string; parents: string[]; trashed: boolean; data: Buffer; appProperties?: Record<string, string> }

export class FakeDrive {
  files = new Map<string, File>()
  calls = 0
  private seq = 0
  token = 'jo-token'

  add(f: Omit<File, 'id' | 'trashed'> & { id?: string }): File {
    const file: File = { trashed: false, ...f, id: f.id ?? `f${++this.seq}` }
    this.files.set(file.id, file)
    return file
  }

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    this.calls++
    const auth = (init.headers as Record<string, string>)?.Authorization
    if (auth !== `Bearer ${this.token}`) return new Response('unauthorized', { status: 401 })
    const u = new URL(url)
    const method = init.method ?? 'GET'
    const m = /^\/(upload\/)?drive\/v3\/files(?:\/([^/]+))?$/.exec(u.pathname)
    if (!m) return new Response('not found', { status: 404 })
    const [, upload, id] = m
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'Content-Type': 'application/json' } })

    if (!id && method === 'GET') {
      const q = u.searchParams.get('q') ?? ''
      let list = [...this.files.values()].filter((f) => !f.trashed)
      const app = /appProperties has \{ key='(\w+)' and value='(\w+)' \}/.exec(q)
      if (app) list = list.filter((f) => f.appProperties?.[app[1]] === app[2])
      const parent = /'([^']+)' in parents/.exec(q)
      if (parent) list = list.filter((f) => f.parents.includes(parent[1]))
      const name = /name='((?:[^'\\]|\\.)*)'/.exec(q)
      if (name) list = list.filter((f) => f.name === name[1].replace(/\\(.)/g, '$1'))
      return json({ files: list.map(({ id, name, mimeType }) => ({ id, name, mimeType })) })
    }
    if (!id && method === 'POST' && !upload) {
      const meta = JSON.parse(String(init.body))
      return json({ id: this.add({ name: meta.name, mimeType: meta.mimeType, parents: meta.parents ?? ['root'], data: Buffer.alloc(0), appProperties: meta.appProperties }).id })
    }
    if (!id && method === 'POST' && upload) {
      const body = Buffer.from(init.body as Uint8Array)
      const boundary = /boundary=(\S+)/.exec((init.headers as Record<string, string>)['Content-Type'])![1]
      const text = body.toString('latin1')
      const parts = text.split(`--${boundary}`)
      const meta = JSON.parse(Buffer.from(parts[1], 'latin1').toString('utf8').split('\r\n\r\n')[1])
      const mediaPart = parts[2]
      const media = Buffer.from(mediaPart.slice(mediaPart.indexOf('\r\n\r\n') + 4, mediaPart.length - 2), 'latin1')
      return json({ id: this.add({ name: meta.name, mimeType: meta.mimeType, parents: meta.parents, data: media }).id })
    }
    const file = id ? this.files.get(decodeURIComponent(id)) : undefined
    if (!file) return new Response('not found', { status: 404 })
    if (method === 'GET') {
      if (u.searchParams.get('alt') === 'media') return new Response(new Uint8Array(file.data), { status: 200 })
      return json({ id: file.id, name: file.name })
    }
    if (method === 'PATCH' && upload) { file.data = Buffer.from(init.body as Uint8Array); return json({ id: file.id }) }
    if (method === 'PATCH') {
      const meta = JSON.parse(String(init.body ?? '{}'))
      if (meta.trashed) file.trashed = true
      if (meta.name) file.name = meta.name
      const add = u.searchParams.get('addParents'), rem = u.searchParams.get('removeParents')
      if (add && rem) file.parents = [...file.parents.filter((p) => p !== rem), add]
      return json({ id: file.id })
    }
    return new Response('bad request', { status: 400 })
  }
}
