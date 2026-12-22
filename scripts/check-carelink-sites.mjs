// Run from the CareLink repository root after npm ci. No files emitted.
import console from 'node:console'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(resolve('package.json'))
const { build } = await import(pathToFileURL(require.resolve('vite')))
for (const mode of ['portal', 'admin']) {
  const admin = mode === 'admin'
  const out = await build({
    root: resolve('apps', mode),
    configFile: resolve('vite.config.ts'),
    mode,
    logLevel: 'error',
    build: { write: false },
  })
  const chunks = [out]
    .flat()
    .flatMap((x) => x.output)
    .filter((c) => c.type === 'chunk')
  const ids = [
    ...new Set(
      chunks
        .flatMap((c) => Object.keys(c.modules).filter((id) => c.modules[id].renderedLength > 0))
        .map((id) => id.replaceAll('\\', '/').split('/src/').pop()),
    ),
  ]
  const forbidden = admin
    ? /^(areas\/(public|patient|lab|doctor)\/|areas\/shared\/PortalRoutes\.|data\/supabase\/chart-signals\.)/
    : /^(areas\/(hospital|admin)\/|areas\/shared\/LiveAdmin\.)/
  const bad = ids.filter((id) => forbidden.test(id))
  const own = ids.some((id) => (admin ? /^areas\/shared\/LiveAdmin\./ : /^areas\/public\/Landing\./).test(id))
  const markers = (
    admin
      ? ['a_chart_revision', 'a_chart_signal', 'Patient workspace']
      : ['d_feed_signal', 'Platform oversight', 'City General operations']
  ).filter((s) => chunks.some((c) => c.code.includes(s)))
  const fail = !own || bad.length || markers.length
  console.log(mode, fail ? 'FAIL' : 'PASS', {
    chunks: chunks.length,
    own,
    foreignModules: bad.length,
    examples: bad.slice(0, 5),
    markers,
  })
  if (fail) process.exitCode = 1
}
