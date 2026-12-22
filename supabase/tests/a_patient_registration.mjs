import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { patientEnrollment, registrationArguments } from '../functions/a-patient-enrollment/enroll.ts'

// Disposable bootstrap only. Exercise the production handler and bytea wire
// mapping with named PostgreSQL parameters and a synthetic confirmed bearer.
export async function checkPatientRegistration(db) {
  const portal = 'https://portal.invalid'
  const key = randomUUID()
  const owner = { id: randomUUID(), email: 'edge@carelink.invalid', phone: '+923000000057',
    email_confirmed_at: '2026-12-22', phone_confirmed_at: '2026-12-22' }
  const body = { fullName: ' Example Adult ', gender: 'Female', dateOfBirth: '1990-01-01',
    identityType: 'cnic', identityNumber: '12345-1234567-1', phone: owner.phone, address: 'Example address',
    emergencyContact: { name: 'Example Contact', relation: 'Sibling', phone: '+923000000058' },
    consents: { terms: true, privacy: true, emergency: true } }
  const scalar = async (sql, params) => (await db.query(sql, params)).rows[0].result
  let failure
  const handle = patientEnrollment({ enabled: true, portal, hmacKey: 'local-fixture' }, {
    authenticate: async () => owner,
    checkRate: (id, request) => scalar('select public.a_check_patient_enrollment_rate($1,$2) result', [id,request]),
    policyVersions: dob => scalar("select public.a_patient_enrollment_context($1)->'policyVersions' result", [dob]),
    register: async input => {
      const args = registrationArguments(input)
      const named = Object.keys(args).map((name,i) => name+' => $'+(i+1)).join(',')
      try {
        return await scalar('select public.b_complete_patient_registration('+named+') result', Object.values(args))
      } catch (error) {
        failure = error.constraint
        throw error
      }
    },
  })
  const submit = async (changes = {}) => {
    await db.query('savepoint attempt; set local role service_role')
    const response = await handle(new globalThis.Request(portal, { method: 'POST', headers: {
      origin: portal, authorization: 'Bearer fixture', 'content-type': 'application/json', 'idempotency-key': key,
    }, body: JSON.stringify({ ...body, ...changes }) }))
    await db.query(response.ok ? 'reset role; release attempt' : 'rollback to attempt; release attempt')
    return response.json()
  }
  await db.query('begin')
  try {
    const publisher = randomUUID()
    await db.query("insert into auth.users(id,email) values($1,'policy@carelink.invalid')", [publisher])
    await db.query("insert into public.profiles(id,email,full_name) values($1,'policy@carelink.invalid','Publisher')", [publisher])
    await db.query('insert into auth.users(id,email,phone,email_confirmed_at,phone_confirmed_at) values($1,$2,$3,now(),now())',
      [owner.id,owner.email,owner.phone])
    assert.deepEqual(await submit(), {code:'CONSENT_POLICY_UNAVAILABLE'})
    await db.query(`insert into carelink_private.a_enrollment_policy_versions(policy_type,version,content_sha256,created_by)
      select t,'v1',sha256(convert_to(t,'UTF8')),$1 from unnest(array['terms','privacy','emergency']) t`, [publisher])
    // Fail after patient, details and health profile writes. Recover the SQL statement before
    // checking rollback so a successful but malformed response cannot pass.
    await db.query('alter table public.consents add constraint force_failure check(false) not valid')
    assert.deepEqual(await submit(), {code:'REGISTRATION_UNAVAILABLE'})
    assert.equal(failure, 'force_failure')
    assert.equal(await scalar('select count(*)::int result from public.profiles where id=$1',[owner.id]), 0)
    await db.query('alter table public.consents drop constraint force_failure')
    const receipt = await submit()
    assert.match(receipt.carelinkId, /^CL-[A-Z0-9-]{4,64}$/)
    assert.deepEqual(await submit({gender:'female',identityNumber:'1234512345671'}), receipt)
    assert.deepEqual(await submit({identityNumber:'12345-1234567-2'}), {code:'IDEMPOTENCY_CONFLICT'})
    assert.deepEqual(await submit({address:'Another address'}), {code:'IDEMPOTENCY_CONFLICT'})
    await db.query("update carelink_private.a_enrollment_policy_versions set is_current=false where policy_type='terms'")
    await db.query("insert into carelink_private.a_enrollment_policy_versions values('terms','v2',sha256('new'::bytea),now(),$1,true)", [publisher])
    assert.deepEqual(await submit(), {code:'IDEMPOTENCY_CONFLICT'})
    assert.equal(await scalar("select count(*)::int result from public.consents where user_id=$1 and version='v1'",[owner.id]),3)
    assert.equal(await scalar("select count(*)::int result from public.role_assignments where user_id=$1 and role='patient' and status='active'",[owner.id]),1)
    assert.equal(await scalar("select count(*)::int result from public.audit_logs where entity_id=$1 and action='patient.registered'",[receipt.patientId]),1)
    await db.query("update public.profiles set account_status='suspended' where id=$1",[owner.id])
    assert.deepEqual(await submit(), {code:'REGISTRATION_UNAVAILABLE'})
    const other = randomUUID()
    await db.query("insert into auth.users(id,email) values($1,'other@carelink.invalid')",[other])
    for(let i=0;i<6;i++){
      assert.equal(await scalar('select public.a_check_patient_enrollment_rate($1,$2) result',[other,key]),i<5)
    }
  } finally {
    await db.query('rollback')
  }
}
