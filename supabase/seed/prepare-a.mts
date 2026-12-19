// Generates SQL only. This script has no database client or network connection.
import { createFixtures } from '../../src/data/mock/fixtures.ts'

const f = createFixtures()
const sql = ['begin;', 'set local standard_conforming_strings = on;']
function literal(value: string | null) {
  return value === null ? 'null' : "'" + value.replaceAll("'", "''") + "'"
}

function insert(table: string, columns: string, rows: (string | null)[][], key = 'id') {
  const values = rows.map(row => '(' + row.map(literal).join(',') + ')').join(',\n')
  sql.push('insert into public.' + table + '(' + columns + ') values\n' + values +
    '\non conflict (' + key + ') do nothing;')
}

// The test-only helper requires the disposable Auth stub and an exact fictional email.
for (const account of f.accounts) {
  sql.push('select carelink_test.add_fictional_user(' + literal(account.userId) + ',' + literal(account.email) + ');')
}
insert('profiles', 'id,full_name,email', f.accounts.map(a => {
  const person = [...f.doctors, ...f.patients].find(p => p.userId === a.userId)
  const org = [...f.hospitals, ...f.labs].find(o => o.id === a.ctxId)
  const name = person?.name ?? (org ? org.name + (a.role === 'lab_staff' ? ' Staff' : ' Admin') : 'CareLink Admin')
  return [a.userId, name, a.email]
}))
for (const [table, orgs] of [['hospitals', f.hospitals], ['laboratories', f.labs]] as const) {
  insert(table, 'id,name,verification_status,account_status',
    orgs.map(o => [o.id, o.name, o.status, 'active']))
}
insert('role_assignments', 'user_id,role,status,context_type,context_id',
  f.accounts.map(a => [a.userId, a.role, a.status,
    a.role === 'lab_staff' ? 'laboratory' : a.role === 'hospital_admin' ? 'hospital' : null, a.ctxId]),
  'user_id,role,context_type,context_id')
insert('doctors', 'id,user_id,registration_number',
  f.doctors.map((d, i) => [d.id, d.userId, 'DEMO-REG-' + (i + 1)]))
insert('doctor_verifications', 'doctor_id,status,licence_path,degree_path',
  f.doctors.map(d => [d.id, d.licence, 'demo/' + d.id + '/licence', 'demo/' + d.id + '/degree']), 'doctor_id')
insert('doctor_hospital_affiliations', 'id,doctor_id,hospital_id,initiated_by,status',
  f.affiliations.map(a => [a.id, a.doctorId, a.hospitalId,
    f.doctors.find(d => d.id === a.doctorId)!.userId, a.status]))
insert('private_clinic_applications', 'id,doctor_id,status,payload',
  [[f.approvedClinicApplicationId, f.clinic.doctorId, 'approved', JSON.stringify({ name: f.clinic.name })]])
insert('clinic_locations', 'id,doctor_id,application_id,name,verification_status,account_status',
  [[f.clinic.id, f.clinic.doctorId, f.approvedClinicApplicationId, f.clinic.name, f.clinic.status, 'active']])

// Opaque test identifiers only. B supplies real registration, identities and clinical fixtures.
insert('patients', 'id,user_id,carelink_id,identity_hash',
  f.patients.map(p => [p.id, p.userId, p.carelinkId, '\\x' + p.id.replaceAll('-', '').repeat(2)]))

// Closed historical examples never grant access. Use the trusted writer for the audit chain.
for (const [index, e] of f.emergencyEvents.entries()) {
  const time = (minutes: number) => new Date(Date.parse(f.now) + (minutes - 120 * (index + 1)) * 60000).toISOString()
  insert('access_sessions',
    'id,doctor_user_id,patient_id,type,context_type,context_id,scope,started_at,last_activity_at,expires_at,ended_at,created_at,updated_at',
    [[e.sessionId, e.doctorUserId, e.patientId, 'emergency', 'hospital', f.city.id, 'summary',
      time(0), time(4), time(120), time(5), time(0), time(5)]])
  sql.push(`do $$
begin
  insert into public.emergency_access_logs(id,session_id,category,reason,acknowledged_at,
    outcome_note,outcome_at,created_at,updated_at)
  values (${literal(e.id)},${literal(e.sessionId)},'other','Fictional emergency rehearsal',${literal(time(0))},
    'Fictional exercise closed',${literal(time(6))},${literal(time(0))},${literal(time(6))})
    on conflict (id) do nothing;
  if found then
    perform public.log_audit('emergency.open','emergency_event',${literal(e.id)},'{"demo":true}',${literal(e.doctorUserId)},'doctor');
    perform public.log_audit('access.session_ended','access_session',${literal(e.sessionId)},'{"demo":true}',${literal(e.doctorUserId)},'doctor');
    perform public.log_audit('emergency.outcome_recorded','emergency_event',${literal(e.id)},'{"demo":true}',${literal(e.doctorUserId)},'doctor');
  end if;
end $$;`)
}
sql.push('commit;')
process.stdout.write(sql.join('\n') + '\n')
