// Összeállítja az egykattintásos Claude Desktop bővítményt (egeszseg-wiki.mcpb).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const stage = path.join(root, '.tmp', 'mcpb')
rmSync(stage, { recursive: true, force: true })
mkdirSync(path.join(stage, 'dist'), { recursive: true })
cpSync(path.join(root, 'dist', 'index.mjs'), path.join(stage, 'dist', 'index.mjs'))
for (const f of ['manifest.json', 'LICENSE', 'README.md', 'icon.png']) {
  if (existsSync(path.join(root, f))) cpSync(path.join(root, f), path.join(stage, f))
}
const bin = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'mcpb.cmd' : 'mcpb')
execFileSync(bin, ['validate', path.join(stage, 'manifest.json')], { stdio: 'inherit' })
execFileSync(bin, ['pack', stage, path.join(root, 'egeszseg-wiki.mcpb')], { stdio: 'inherit' })
