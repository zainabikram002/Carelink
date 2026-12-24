import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { patientEnrollment, registrationArguments } from '../functions/a-patient-enrollment/enroll.ts'

// Disposable bootstrap only. Exercise the production handler and bytea wire
// mapping with a confirmed Auth email and phone.
export async function checkPatientRegistration(db, publicMode = false) {
  const portal = 'https://portal.invalid'
  const key = randomUUID()
  const owner = { id: randomUUID(), email: 'edge@carelink.invalid', phone: '+923000000057',
    email_confirmed_at: '2026-12-22', phone_confirmed_at: '2026-12-22' }
  const body = { fullName: ' Example Adult ', gender: 'Female', dateOfBirth: '1990-01-01',
    identityType: 'cnic', identityNumber: '12345-1234567-1', phone: '+923000000057', address: 'Example address',
    emergencyContact: { name: 'Example Contact', relation: 'Sibling', phone: '+923000000058' },
    consents: { terms: true, privacy: true, emergency: true },
    consentVersions: { terms: 'v1', privacy: 'v1', emergency: 'v1' } }
  const scalar = async (sql, params) => (await db.query(sql, params)).rows[0].result
  let failure
  const handle = patientEnrollment({ controlledEnabled: !publicMode, publicEnabled: publicMode,
    allowedUserIds: new Set(publicMode ? [] : [owner.id]), portal, hmacKey: 'local-fixture' }, {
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
  const submit = async (changes = {}, requestKey = key) => {
    await db.query('savepoint attempt; set local role service_role')
    const response = await handle(new globalThis.Request(portal, { method: 'POST', headers: {
      origin: portal, authorization: 'Bearer fixture', 'content-type': 'application/json', 'idempotency-key': requestKey,
    }, body: JSON.stringify({ ...body, ...changes }) }))
    await db.query(response.ok ? 'reset role; release attempt' : 'rollback to attempt; release attempt')
    return response.json()
  }
  await db.query('begin')
  try {
    // Fail on any second service-callable overload, including another set
    // of named arguments that could make PostgREST dispatch ambiguous.
    const { rows } = await db.query(`
      select proargnames, oidvectortypes(proargtypes) as types, prorettype::regtype::text as output
      from pg_proc where pronamespace='public'::regnamespace
        and proname='b_complete_patient_registration'
        and has_function_privilege('service_role',oid,'execute')`)
    assert.deepEqual(rows, [{
      proargnames: ['p_owner_id','p_request_id','p_identity_hash','p_identity_hash_version',
        'p_request_fingerprint','p_registration','p_consent_versions'],
      types: 'uuid, uuid, bytea, text, bytea, jsonb, jsonb', output:'jsonb',
    }])
    const publisher = randomUUID()
    await db.query("insert into auth.users(id,email) values($1,'policy@carelink.invalid')", [publisher])
    await db.query("insert into public.profiles(id,email,full_name) values($1,'policy@carelink.invalid','Publisher')", [publisher])
    await db.query('insert into auth.users(id,email,phone,email_confirmed_at,phone_confirmed_at) values($1,$2,$3,now(),now())',
      [owner.id,owner.email,publicMode ? owner.phone.slice(1) : owner.phone])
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
    // B writes the audit last. A failure here must undo the role, consents,
    // patient and retry receipt together, leaving the same key usable.
    await db.query(`alter table public.audit_logs add constraint fail_registration_audit
      check(action <> 'patient.registered') not valid`)
    assert.deepEqual(await submit(), {code:'REGISTRATION_UNAVAILABLE'})
    assert.equal(failure, 'fail_registration_audit')
    assert.equal(await scalar(`select (
      exists(select from public.profiles where id=$1) or
      exists(select from public.patients where user_id=$1) or
      exists(select from public.consents where user_id=$1) or
      exists(select from public.role_assignments where user_id=$1) or
      exists(select from carelink_private.b_patient_enrollment_requests where owner_id=$1)
    ) result`,[owner.id]), false)
    await db.query('alter table public.audit_logs drop constraint fail_registration_audit')
    const receipt = await submit()
    assert.match(receipt.carelinkId, /^CL-[A-Z0-9-]{4,64}$/)
    assert.deepEqual(await submit({gender:'female',identityNumber:'1234512345671'}), receipt)
    assert.deepEqual(await submit({},randomUUID()), {code:'IDEMPOTENCY_CONFLICT'})
    assert.deepEqual(await submit({identityNumber:'12345-1234567-2'}), {code:'IDEMPOTENCY_CONFLICT'})
    assert.deepEqual(await submit({address:'Another address'}), {code:'IDEMPOTENCY_CONFLICT'})
    // Keep the consent snapshot current while testing independent authorization failures.
    assert.equal(await scalar("select count(*)::int result from public.consents where user_id=$1 and version='v1'",[owner.id]),3)
    assert.equal(await scalar("select count(*)::int result from public.role_assignments where user_id=$1 and role='patient' and status='active'",[owner.id]),1)
    assert.equal(await scalar("select count(*)::int result from public.audit_logs where entity_id=$1 and action='patient.registered'",[receipt.patientId]),1)
    assert.equal(await scalar("select exists(select from public.audit_logs where entity_id=$1 and action='patient.registered' and metadata->>'authPhoneConfirmed'='true') result",[receipt.patientId]),true)
    await db.query("savepoint contact_change")
    await db.query('update auth.users set phone_confirmed_at=null where id=$1',[owner.id])
    assert.deepEqual(await submit({},randomUUID()), {code:'REGISTRATION_NOT_CONFIRMED'})
    await db.query("update public.profiles set account_status='suspended' where id=$1",[owner.id])
    assert.deepEqual(await submit(), {code:'REGISTRATION_UNAVAILABLE'})
    await db.query("rollback to contact_change")
    await db.query("update carelink_private.a_enrollment_policy_versions set is_current=false where policy_type='terms'")
    await db.query("insert into carelink_private.a_enrollment_policy_versions values('terms','v2',sha256('new'::bytea),now(),$1,true)", [publisher])
    assert.deepEqual(await submit(), {code:'CONSENT_POLICY_CHANGED'})
    const other = randomUUID()
    await db.query("insert into auth.users(id,email) values($1,'other@carelink.invalid')",[other])
    for(let i=0;i<6;i++){
      assert.equal(await scalar('select public.a_check_patient_enrollment_rate($1,$2) result',[other,key]),i<5)
    }
  } finally {
    await db.query('rollback')
  }
}
