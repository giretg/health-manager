// A plugin motorja (motor.mjs): a src/cli.ts egyetlen fájlba fordítva, a wiki nézegető sablonjával együtt.
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'

await build({
  entryPoints: ['src/cli.ts'],
  outfile: 'plugins/exai-egeszseg-asszisztens/skills/alap/scripts/motor.mjs',
  bundle: true, minify: true, platform: 'node', format: 'esm', target: 'node20',
  define: { __VIEWER_TEMPLATE__: JSON.stringify(readFileSync('src/viewer.html', 'utf8').replace('/*__FONTS__*/', () => readFileSync('src/viewer-fonts.css', 'utf8'))) },
  banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
})
