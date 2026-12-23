// Rehearse the one-time fictional-only organization intake on disposable PostgreSQL.
// This script never reads Supabase credentials or connects to a hosted project.
import console from 'node:console'
import process from 'node:process'
import EmbeddedPostgres from '../src/areas/booking/backend/tests/node_modules/embedded-postgres/dist/index.js'
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'

const port = await new Promise((resolve, reject) => {
  const server = createServer()
  server.on('error', reject)
  server.listen(0, '127.0.0.1', () => {
    const value = server.address().port
    server.close(() => resolve(value))
  })
})
const dir = await mkdtemp(join(tmpdir(), 'carelink-demo-org-intake-'))
const pg = new EmbeddedPostgres({
  databaseDir: join(dir, 'cluster'), port, user: 'postgres', password: randomUUID(),
  persistent: false, autoRehydrateSymlinks: true, postgresFlags: ['-h', '127.0.0.1', '-k', ''],
  onLog: () => {}, onError: console.error,
})
let client
let started = false
try {
  await pg.initialise()
  await pg.start()
  started = true
  client = pg.getPgClient('postgres', '127.0.0.1')
  await client.connect()
  const queryFile = async (path) => client.query((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))

  await queryFile('supabase/tests/local_bootstrap.sql')
  await queryFile('supabase/tests/local_job_stubs.sql')
  const migrations = (await readdir('supabase/migrations')).filter(name =>
    name.endsWith('.sql') && name !== '20261223100000_b_ai_presentation_budget.sql').sort()
  if (migrations.length !== 46) throw Error(`Expected exactly 46 deployed migrations, found ${migrations.length}`)
  for (const name of migrations) await queryFile(`supabase/migrations/${name}`)
  console.log('PASS applied exact 46 deployed migrations')

  await client.query(`create table storage.objects (
    id bigint generated always as identity primary key,
    bucket_id text not null references storage.buckets(id),
    name text not null,
    metadata jsonb not null default '{}',
    unique(bucket_id,name)
  )`)
  const operatorId = '10000000-0000-4000-8000-000000000001'
  await client.query(`insert into auth.users(id,email,email_confirmed_at)
    values($1,'confirmed-main-admin@carelink.invalid',clock_timestamp())`, [operatorId])
  await client.query(`insert into public.profiles(id,full_name,email)
    values($1,'Fictional Main Admin','confirmed-main-admin@carelink.invalid')`, [operatorId])
  await client.query(`insert into public.role_assignments(user_id,role,status)
    values($1,'main_admin','active')`, [operatorId])

  const raw = await readFile('scripts/hosted/fictional-organization-intake.review.sql', 'utf8')
  const sql = raw
    .replace('operator_id constant uuid := NULL;', `operator_id constant uuid := '${operatorId}';`)
    .replace("approved_by constant text := NULL;", "approved_by constant text := 'DISPOSABLE REHEARSAL';")
    .replace("review_reference constant text := NULL;", "review_reference constant text := 'local-disposable-org-intake-test';")
  if (sql === raw || /operator_id constant uuid := NULL;|approved_by constant text := NULL;|review_reference constant text := NULL;/.test(sql)) {
    throw Error('Review placeholders were not safely resolved in the disposable test copy')
  }

  await client.query("insert into storage.buckets(id,name,public) values('carelink-demo-org-evidence','CareLink demo declarations',false)")
  await client.query(`insert into storage.objects(bucket_id,name,metadata) values
    ('carelink-demo-org-evidence','city-general-demo.txt','{"mimetype":"text/plain"}'),
    ('carelink-demo-org-evidence','city-general-laboratory-demo.txt','{"mimetype":"text/plain"}')`)
  await client.query(`insert into storage.objects(bucket_id,name,metadata)
    values('carelink-demo-org-evidence','unexpected.txt','{"mimetype":"text/plain"}')`)
  try {
    await client.query(sql)
    throw Error('Extra declaration object was accepted')
  } catch (error) {
    if (!String(error.message).includes('DEMO_INTAKE_REQUIRES_ONLY_TWO_DECLARATIONS')) throw error
    await client.query('rollback')
    console.log('PASS rejected extra bucket object and rolled back')
  }
  const emptyAfterReject = await client.query('select count(*)::int as n from public.hospitals')
  if (emptyAfterReject.rows[0].n !== 0) throw Error('Failed intake left hospital data behind')
  await client.query("delete from storage.objects where bucket_id='carelink-demo-org-evidence' and name='unexpected.txt'")

  await client.query(sql)
  const orgs = await client.query(`select 'hospital' as kind,name,verification_status,account_status
      from public.hospitals union all
    select 'laboratory',name,verification_status,account_status from public.laboratories order by kind`)
  if (orgs.rows.length !== 2 || orgs.rows.some(row => row.verification_status !== 'pending' || row.account_status !== 'inactive')) {
    throw Error(`Unexpected organization postcondition: ${JSON.stringify(orgs.rows)}`)
  }
  if (!orgs.rows.some(row => row.name === 'City General (DEMO)') ||
      !orgs.rows.some(row => row.name === 'City General Laboratory (DEMO)')) throw Error('Expected fictional organizations missing')

  const audit = await client.query(`select actor_user_id::text as actor,actor_role::text as role,metadata
    from public.audit_logs where action='organization.demo_submitted' order by chain_position`)
  if (audit.rows.length !== 2 || audit.rows.some(row => row.actor !== operatorId || row.role !== 'main_admin' || row.metadata.demoOnly !== true)) {
    throw Error(`Audit attribution failed: ${JSON.stringify(audit.rows)}`)
  }
  const roleCount = await client.query('select count(*)::int as n from public.role_assignments')
  const verificationCount = await client.query("select count(*)::int as n from public.org_verifications where status='pending'")
  if (roleCount.rows[0].n !== 1 || verificationCount.rows[0].n !== 2) throw Error('Role or pending verification postcondition failed')
  console.log('PASS inserted exactly two pending/inactive demo organizations')
  console.log('PASS exactly two audit rows attribute the confirmed Main Admin as main_admin')
  console.log('PASS role count unchanged; two pending verification rows')

  try {
    await client.query(sql)
    throw Error('Duplicate intake was accepted')
  } catch (error) {
    if (!String(error.message).includes('DEMO_INTAKE_REQUIRES_FRESH_PROJECT')) throw error
    await client.query('rollback')
    console.log('PASS duplicate intake rejected without changing data')
  }
} catch (error) {
  console.error('REHEARSAL FAILED', error.code ?? '', error.message)
  process.exitCode = 1
} finally {
  if (client) await client.end().catch(() => {})
  if (started && pg.process?.pid) {
    const child = pg.process
    const closed = new Promise(resolve => child.once('close', resolve))
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { stdio: 'ignore' })
    await new Promise(resolve => killer.once('close', resolve))
    await Promise.race([closed, new Promise(resolve => setTimeout(resolve, 10000))])
    pg.process = undefined
  }
  await rm(dir, { recursive: true, force: true })
}
