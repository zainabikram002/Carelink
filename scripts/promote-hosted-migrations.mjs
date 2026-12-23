import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'

const root = process.cwd()
const manifests = [
  'docs/PHASE37A_MIGRATION_REHEARSAL.csv',
  'docs/PHASE38_MIGRATION_REHEARSAL.csv',
  'docs/PHASE39_MIGRATION_REHEARSAL.csv',
  'docs/AI_QUOTA_MIGRATION_SOURCE.csv',
]
const cutoverVersions = [
  '20261219122700', '20261219123000', '20261219124000', '20261219125000',
  '20261219130000', '20261222120000', '20261222130000', '20261222140000',
]
const deployedVersion = '20261219122700'
const migrationDir = 'supabase/migrations'
const sourceDir = 'supabase/migration-sources'

function parseCsvLine(line) {
  return line.slice(1, -1).split('\",\"')
}

function hash(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function quote(value) {
  return `"${String(value).replaceAll('"', '""')}"`
}

const rows = []
for (const file of manifests) {
  const lines = (await readFile(join(root, file), 'utf8')).trim().split(/\r?\n/)
  rows.push(...lines.slice(1).map(parseCsvLine).map(([baseline, order, filename, state, source, sha256]) => ({
    baseline, order: Number(order), filename, state, source, sha256: sha256.toLowerCase(), manifest: file,
  })))
}
if (rows.length !== 54) throw new Error(`Expected 54 source inputs, found ${rows.length}`)

const cutover = rows.filter(row => cutoverVersions.some(version => row.filename.startsWith(version + '_')))
if (cutover.length !== 8 || cutover.map(row => row.filename.slice(0, 14)).join(',') !== cutoverVersions.join(',')) {
  throw new Error('Atomic report/security cutover input order does not match the approved eight versions')
}

for (const row of rows) {
  const bytes = await readFile(join(root, row.source))
  if (hash(bytes) !== row.sha256) throw new Error(`Source digest mismatch: ${row.source}`)
}

await mkdir(join(root, sourceDir), { recursive: true })
for (const row of cutover) {
  const archivalName = row.filename
  const sourcePath = join(root, row.source)
  const archivePath = join(root, sourceDir, archivalName)
  if (sourcePath !== archivePath) await copyFile(sourcePath, archivePath)
  row.promotedSource = `${sourceDir}/${archivalName}`
}

const reportManifest = join(root, 'docs/PHASE37A_MIGRATION_REHEARSAL.csv')
const reportLines = (await readFile(reportManifest, 'utf8')).trim().split(/\r?\n/)
const byName = new Map(cutover.map(row => [row.filename, row]))
const updatedLines = [reportLines[0], ...reportLines.slice(1).map(line => {
  const values = parseCsvLine(line)
  const row = byName.get(values[2])
  if (row) values[4] = row.promotedSource
  return values.map(quote).join(',')
})]
await writeFile(reportManifest, updatedLines.join('\n') + '\n')

const oldCutoverFiles = cutover.filter(row => row.source.startsWith(migrationDir + '/'))
for (const row of oldCutoverFiles) await rm(join(root, row.source))

const composite = execFileSync(process.execPath, ['scripts/stage-report-migrations.mjs'], { cwd: root })
const compositeName = `${deployedVersion}_b_report_security_atomic_cutover.sql`
await writeFile(join(root, migrationDir, compositeName), composite)

const sourceToDeploy = new Map()
for (const row of rows) {
  const isCutover = cutover.includes(row)
  const isAiQuotaMigration = row.source === 'supabase/migration-sources/ai-review/20261223100000_b_ai_presentation_budget.sql'
  const promotedFile = isCutover
    ? compositeName
    : row.source.startsWith(migrationDir + '/') || isAiQuotaMigration
      ? row.filename
      : null
  const promotedVersion = isCutover ? deployedVersion : row.filename.slice(0, 14)
  if (!isCutover && isAiQuotaMigration) {
    const bytes = await readFile(join(root, row.source))
    const destination = join(root, migrationDir, row.filename)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, bytes)
  } else if (!isCutover && !promotedFile) {
    const bytes = await readFile(join(root, row.source))
    const destination = join(root, migrationDir, row.filename)
    await mkdir(dirname(destination), { recursive: true })
    await writeFile(destination, bytes)
  }
  sourceToDeploy.set(row.filename, { promotedVersion, promotedFile, isCutover })
}

const deployable = (await readdir(join(root, migrationDir)))
  .filter(file => file.endsWith('.sql')).sort()
if (deployable.length !== 47) throw new Error(`Expected 47 deployable migrations after grouping, found ${deployable.length}`)
const mappedDeployable = [...new Set([...sourceToDeploy.values()].map(mapping => mapping.promotedFile))].sort()
if (mappedDeployable.length !== deployable.length || mappedDeployable.some((file, index) => file !== deployable[index])) {
  throw new Error('Deployable SQL directory does not match the unique promoted-source mapping')
}

const header = ['source_order', 'source_version', 'source_filename', 'ledger_state', 'source_path', 'source_sha256', 'promoted_version', 'promoted_filename', 'atomic_group']
const promotionRows = rows.map((row, index) => {
  const mapping = sourceToDeploy.get(row.filename)
  const sourcePath = row.promotedSource ?? row.source
  return [
    index + 1, row.filename.slice(0, 14), row.filename, row.state, sourcePath, row.sha256,
    mapping.promotedVersion, mapping.promotedFile ?? row.filename,
    mapping.isCutover ? 'report-security-8-input-atomic-cutover' : '',
  ].map(quote).join(',')
})
await writeFile(join(root, 'docs/HOSTED_MIGRATION_PROMOTION.csv'), [header.map(quote).join(','), ...promotionRows].join('\n') + '\n')

const deployHeader = ['deploy_order', 'migration_filename', 'sha256']
const deployRows = []
for (const [index, filename] of deployable.entries()) {
  const bytes = await readFile(join(root, migrationDir, filename))
  deployRows.push([index + 1, filename, hash(bytes)].map(quote).join(','))
}
await writeFile(join(root, 'docs/HOSTED_DEPLOYABLE_MIGRATIONS.csv'), [deployHeader.map(quote).join(','), ...deployRows].join('\n') + '\n')

console.log(JSON.stringify({ sourceInputs: rows.length, sourceDigestsVerified: true, atomicCutoverInputs: cutover.length, deployableMigrations: deployable.length, cutoverMigration: compositeName }, null, 2))
