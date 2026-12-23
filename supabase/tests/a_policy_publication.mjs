import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'

// Only called by the disposable PostgreSQL runner. Auth sessions are synthetic.
export async function checkPolicyPublication(db) {
  const dir = 'docs/review/fictional-consent-v3/'
  const inputs = JSON.parse(await readFile(dir + 'patient-publication.json', 'utf8'))
  const versions = { terms: 'demo-terms-v2', privacy: 'demo-privacy-v3', emergency: 'demo-emergency-v1' }
  assert.deepEqual(inputs.map(op => op.policyType), Object.keys(versions))
  const scalar = async (sql, args) => (await db.query(sql, args)).rows[0].value
  const user = randomUUID()
  const email = 'publisher@carelink.invalid'
  async function login() {
    const id = randomUUID()
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [id, user])
    const attempt = await scalar("select public.a_begin_login($1,'admin','main_admin') as value", [email])
    const login = await scalar('select public.a_finish_login($1,$2,$3) as value', [attempt.attempt, user, id])
    assert.equal(login.ok, true)
    return id
  }
  await db.query('begin')
  try {
    await db.query('insert into auth.users(id) values ($1)', [user])
    await db.query("insert into public.profiles(id,full_name,email) values ($1,'Demo Admin',$2)", [user,email])
    await db.query("insert into public.role_assignments(user_id,role,status) values ($1,'main_admin','active')", [user])
    const current = await login()
    const admin = async () => {
      await db.query('set local role authenticated')
      await db.query("select set_config('request.jwt.claims',$1,true)",
        [JSON.stringify({ sub: user, session_id: current, role: 'authenticated' })])
    }
    const policies = () => scalar('select public.a_admin_get_operation_policies() as value')
    await admin()
    assert.deepEqual(await policies(), [])
    for (const op of inputs) {
      const { policyType, version, contentSha256 } = op
      assert.equal(op.kind, 'policy_version')
      assert.equal(op.expectedVersion, null)
      assert.equal(version, versions[policyType])
      const bytes = await readFile(dir + policyType + '.txt')
      assert.equal(createHash('sha256').update(bytes).digest('hex'), contentSha256)
      const challenge = await scalar('select public.a_prepare_admin_operation($1) as value', [op])
      await db.query('reset role')
      // Separate Auth requests normally have separate transaction timestamps.
      // Use the same synthetic fresh-login fixture as a_admin_confirmation.sql.
      const fresh = randomUUID()
      await db.query('insert into auth.sessions(id,user_id) values($1,$2)', [fresh, user])
      await db.query(`insert into carelink_private.logins(id,user_id,site,role,expires_at,created_at)
        values ($1,$2,'admin','main_admin',clock_timestamp()+interval '10 minutes',clock_timestamp())`,
        [fresh, user])
      await db.query("set local role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)")
      const result = await scalar('select public.a_confirm_admin_operation($1,$2,$3) as value',
        [current, fresh, challenge.operationId])
      assert.deepEqual(result, { ok: true, operationId: challenge.operationId, result: { policyType, version } })
      await db.query('reset role')
      assert.equal(await scalar(`select count(*)::int as value from public.audit_logs
        where actor_user_id=$1 and actor_role='main_admin' and action='policy.version_changed'
        and metadata->>'policyType'=$2 and metadata->>'version'=$3`, [user,policyType,version]), 1)
      await admin()
      const published = (await policies()).find(row => row.policyType === policyType)
      assert.equal(published?.version, version)
      assert.equal(published?.contentSha256, contentSha256)
    }
    assert.equal((await policies()).length, 3)
    await db.query("reset role; set local role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true)")
    assert.deepEqual(await scalar("select public.a_patient_enrollment_context(date '1990-01-01') as value"),
      { policyVersions: versions })
  } finally {
    await db.query('rollback')
  }
}
