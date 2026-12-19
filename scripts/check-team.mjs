// Opt-in check of the reviewed snapshots. Never checkout, merge or push another branch.
import { execFileSync, spawnSync } from 'node:child_process'
import console from 'node:console'
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const root = process.cwd()
mkdirSync('dist', { recursive: true })
const snapshot = mkdtempSync(resolve('dist/team-check-'))
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', windowsHide: true })
function extract(ref, paths) {
  const archive = join(snapshot, ref + '.tar')
  git('archive', '--format=tar', '--output=' + archive, ref, '--', ...paths)
  execFileSync('tar', ['-xf', archive, '-C', snapshot], { windowsHide: true })
}
function check(name, ...args) {
  const result = spawnSync(process.execPath, args, {
    cwd: snapshot, encoding: 'utf8', windowsHide: true, timeout: 120000,
  })
  if (result.error) throw result.error
  const output = result.stdout + result.stderr
  writeFileSync(join(snapshot, name + '.log'), output)
  const diagnostics = output.match(/^.*error TS\d+.*$/gm) ?? []
  console.log(name, result.status === 0 ? 'passed' : 'failed',
    diagnostics.length ? diagnostics.length + ' TypeScript errors' : '')
  if (result.status !== 0) {
    console.error(diagnostics.length ? diagnostics.slice(0, 3).join('\n') : output.slice(-1200))
    process.exitCode = 1
  }
}

console.log('Snapshot', snapshot)
extract('HEAD', ['src', 'apps', 'tests', 'supabase', 'package.json', 'tsconfig.json',
  'vitest.config.ts', 'vite.config.ts', 'postcss.config.js', 'tailwind.config.ts'])
extract('4162f22', ['src/areas/lab', 'src/areas/patient', 'src/data/mock/b.ts',
  'src/data/mock/report-file.ts', 'src/data/b-mock.ts', 'tests/lab', 'tests/patient'])
copyFileSync('integration/patient-flow.ts', join(snapshot, 'tests/patient-flow.test.ts'))
const tsc = resolve(root, 'node_modules/typescript/bin/tsc')
check('ab-types', tsc, '--noEmit')
check('ab-vitest', resolve(root, 'node_modules/vitest/vitest.mjs'), 'run')

const doctorRef = '2d27272'
extract(doctorRef, ['src/areas/booking', 'src/areas/doctor'])
copyFileSync('integration/doctor-port.ts', join(snapshot, 'tests/doctor-port.ts'))
const cTests = git('ls-tree', '-r', '--name-only', doctorRef, '--', 'src/areas/doctor', 'src/areas/booking')
  .split(/\r?\n/).filter(file => file.endsWith('.test.ts'))
check('c-node', '--experimental-strip-types', '--test', ...cTests)
writeFileSync(join(snapshot, 'tsconfig.port.json'), JSON.stringify({
  extends: './tsconfig.json', include: ['tests/doctor-port.ts', 'src/**/*.d.ts'],
}))
check('ac-port', tsc, '--noEmit', '-p', 'tsconfig.port.json')
check('abc-types', tsc, '--noEmit')
