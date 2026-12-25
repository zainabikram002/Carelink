// Use only in the disposable cluster after the local seed and Module C booking draft.
// The caller provides three separate connected PostgreSQL clients (node-postgres).
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkBookingRace(owner, first, second) {
  const slot = randomUUID()
  const query = "select public.book_appointment($1,$2,'Test','Synthetic booking race') as booking"
  const { rows: [db] } = await owner.query("select to_regprocedure('carelink_test.add_fictional_user(uuid,text)') as stub")
  assert.ok(db.stub, 'Disposable test bootstrap required')
  const { rows: patients } = await owner.query(`
    select p.id,p.user_id,u.email from public.patients p join public.profiles u on u.id=p.user_id
    where u.email like '%@carelink.invalid' order by p.id limit 2`)
  assert.equal(patients.length, 2)
  const { rowCount } = await owner.query(`
    insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
    select $1,d.id,h.id,now()+interval '6 hours',now()+interval '6 hours 20 minutes'
    from public.doctors d join public.profiles p on p.id=d.user_id
    join public.hospitals h on h.name='City General'
    where p.email='samira@carelink.invalid' and public.has_doctor_privilege(d.id,'hospital',h.id)`, [slot])
  assert.equal(rowCount, 1)
  for (const patient of patients) {
    const sid = randomUUID()
    await owner.query('insert into auth.sessions(id,user_id) values($1,$2)', [sid, patient.user_id])
    const { rows: [login] } = await owner.query(`
      select public.a_finish_login((public.a_begin_login($1,'portal','patient')->>'attempt')::uuid,$2,$3) as result`,
    [patient.email, patient.user_id, sid])
    assert.equal(login.result.ok, true)
    patient.claims = JSON.stringify({ sub: patient.user_id, session_id: sid, role: 'authenticated' })
  }
  try {
    for (const [i, client] of [first, second].entries()) {
      await client.query("begin; set local statement_timeout='12s'; set local role authenticated")
      await client.query("select set_config('request.jwt.claims',$1,true)", [patients[i].claims])
    }
    const { rows: [winner] } = await first.query(query, [slot, patients[0].id])
    assert.equal(winner.booking.patientId, patients[0].id)
    const contender = second.query(query, [slot, patients[1].id]).then(() => 'unexpected success', e => e.message)
    // Confirm actual lock contention before releasing the first booking.
    let blocked = false
    for (let i = 0; i < 100 && !blocked; i++) {
      const result = await owner.query('select $1::integer=any(pg_blocking_pids($2)) as blocked',
        [first.processID, second.processID])
      blocked = result.rows[0].blocked
      if (!blocked) await delay(20)
    }
    assert.ok(blocked, 'Expected the second connection to wait on the first')
    await first.query('commit')
    assert.equal(await contender, 'SLOT_TAKEN')
    const result = await owner.query(`
      select a.patient_id,(select count(*)::int from public.audit_logs where entity_id=a.id
        and action='appointment.booked') as audits from public.appointments a
      where a.slot_id=$1 and a.status='booked'`, [slot])
    assert.deepEqual(result.rows, [{ patient_id: patients[0].id, audits: 1 }])
  } finally {
    await first.query('rollback')
    await second.query('rollback')
  }
}
