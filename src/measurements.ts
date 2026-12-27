import type { Vault } from './vault.js'

// ---------- mérések a labs/ oldalakról (dashboardhoz, nézegetőhöz) ----------
export type Measurement = { date: string; value: number | null; raw: string; unit: string; range: string; flag: string }

export async function measurements(vault: Vault) {
  const out: { path: string; title: string; measurements: Measurement[] }[] = []
  for (const page of await vault.listPages()) {
    if (!page.path.startsWith('labs/')) continue
    const list: Measurement[] = []
    for (const line of page.body.split('\n')) {
      if (!line.trim().startsWith('|')) continue
      const c = line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim())
      const d = /(\d{4})[-.](\d{2})[-.](\d{2})/.exec(c[0] ?? '')
      if (!d || c.length < 4) continue
      const n = /^[-+]?\d+(?:[.,]\d+)?$/.exec(c[1])
      list.push({ date: `${d[1]}-${d[2]}-${d[3]}`, value: n ? Number(n[0].replace(',', '.')) : null, raw: c[1], unit: c[2], range: c[3], flag: c[4] ?? '' })
    }
    if (list.length) out.push({ path: page.path, title: page.fm.title, measurements: list.sort((a, b) => a.date.localeCompare(b.date)) })
  }
  return out
}
