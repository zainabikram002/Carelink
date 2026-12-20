// Never switch branches or load the developer's environment into the snapshot.
import { execFileSync, spawnSync } from 'node:child_process'
import console from 'node:console'
import { copyFileSync, globSync, readFileSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true }).trim()
const lines = value => value.split(/\r?\n/).filter(Boolean)
const head = git('rev-parse', 'HEAD')
const candidate = process.argv.includes('--candidate')
mkdirSync('dist', { recursive: true })
const cwd = mkdtempSync(resolve('dist/team-check-'))
console.log('Snapshot', cwd, 'HEAD', head)
const paths = ['apps', 'src', 'supabase', 'tests', 'integration', 'scripts', '*.json', '*.ts', '*.js']
function extract(ref, files) {
  if (!files.length) return
  const archive = join(cwd, ref + '.tar')
  git('archive', '--format=tar', '--output=' + archive, ref, '--', ...files)
  execFileSync('tar', ['-xf', archive, '-C', cwd], { windowsHide: true })
}
extract(head, paths)
const owners = new Map()
if (!candidate) {
  for (const branch of ['admin-portals', 'patient-lab', 'doctor-appointments']) {
    const sha = git('rev-parse', 'refs/remotes/origin/feature/' + branch)
    console.log(branch, sha)
    const base = git('merge-base', head, sha)
    const changed = ref => lines(git('diff', '--no-renames', '--name-only', base, ref, '--', ...paths))
    const ours = new Set(changed(head))
    const files = changed(sha).filter(file => {
      if (!git('ls-tree', sha, '--', file)) throw new Error('Review deletion before combining: ' + file)
      const other = owners.get(file) ?? (ours.has(file) ? head : null)
      if (other && git('diff', '--name-only', other, sha, '--', file)) {
        // Reviewed B factory and D site binding are composed by A. Stop on any newer variant.
        const reviewed = new Map([
          ['admin-portals', 'd69166d129c572fca8551ad1b7a8ebe6f67202c3'],
          ['patient-lab', '28049d074ac967d36bd4ecdb93575a54842b7e5c'],
        ])
        if (other === head && file === 'src/data/mock/index.ts' &&
            reviewed.get(branch) === git('rev-parse', sha + ':' + file)) return false
        if (other === head && branch === 'admin-portals' && file === 'src/data/index.ts' &&
            git('rev-parse', sha + ':' + file) === 'a36c398d567fa8059b7d4e245bf3d086b7048435') {
          // D adds only the admin exports after the unchanged foundation entry point.
          const original = git('show', base + ':' + file)
          const admin = git('show', sha + ':' + file)
          const current = git('show', head + ':' + file)
          if (!admin.startsWith(original) || current.includes('listAdminQueue')) {
            throw new Error('Review data exports before combining')
          }
          writeFileSync(join(cwd, file), current + admin.slice(original.length) + '\n')
          return false
        }
        throw new Error('Overlapping edits require review: ' + file)
      }
      owners.set(file, sha)
      return !other
    })
    extract(sha, files)
  }
}
const versions = new Map()
for (const file of readdirSync(join(cwd, 'supabase/migrations')).filter(f => f.endsWith('.sql'))) {
  const version = file.split('_')[0]
  if (versions.has(version)) {
    console.error('Duplicate migration version', versions.get(version), file)
    process.exitCode = 1
  }
  versions.set(version, file)
}
for (const file of ['patient-flow', 'doctor-port']) {
  copyFileSync(join(cwd, 'integration', file + '.ts'),
    join(cwd, 'tests', file + (file === 'patient-flow' ? '.test.ts' : '.ts')))
}
const env = { ...process.env, VITE_DATA_MODE: 'mock', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' }
function check(name, ...args) {
  const result = spawnSync(process.execPath, args, {
    cwd, env, encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 8 * 1024 * 1024,
  })
  if (result.error) throw result.error
  const output = result.stdout + result.stderr
  writeFileSync(join(cwd, name + '.log'), output)
  const diagnostics = output.match(/^.*error TS\d+.*$/gm) ?? []
  console.log(name, result.status === 0 ? 'passed' : 'failed',
    diagnostics.length ? diagnostics.length + ' TypeScript errors' : '')
  if (result.status !== 0) {
    console.error(diagnostics.length ? diagnostics.slice(0, 3).join('\n') : output.slice(-700))
    process.exitCode = 1
  }
  return result.status === 0
}
if (!process.env.npm_execpath) throw new Error('Run via npm run test:team')
if (!check('install', process.env.npm_execpath, 'ci', '--ignore-scripts', '--prefer-offline', '--no-audit', '--no-fund')) {
  throw new Error('Snapshot dependencies unavailable')
}
const tsc = 'node_modules/typescript/bin/tsc'
check('types', tsc, '--noEmit')
writeFileSync(join(cwd, 'tsconfig.port.json'), JSON.stringify({
  extends: './tsconfig.json', include: ['tests/doctor-port.ts', 'src/**/*.d.ts'],
}))
check('ac-port', tsc, '--noEmit', '-p', 'tsconfig.port.json')
const nodeTests = globSync('src/areas/{doctor,booking}/**/*.test.ts', { cwd })
  .filter(file => readFileSync(join(cwd, file), 'utf8').includes('node:test'))
if (nodeTests.length) check('c-node', '--experimental-strip-types', '--test', ...nodeTests)
check('unit', 'node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=2')
check('build', process.env.npm_execpath, 'run', 'build')
