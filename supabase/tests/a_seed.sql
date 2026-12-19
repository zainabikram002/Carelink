-- Run after two identical seed passes in an otherwise empty local test database.
begin;
do $$
declare
  samira uuid;
  patient uuid;
  city uuid;
  clinic uuid;
  admin uuid;
  admin_session uuid := gen_random_uuid();
  attempt jsonb;
begin
  assert (select count(*) from auth.users)=17;
  assert (select count(*) from public.profiles)=17;
  assert (select count(*) from public.role_assignments)=17;
  assert (select count(distinct role) from public.role_assignments)=5;
  assert (select count(*) from public.hospitals)=3;
  assert (select count(*) from public.laboratories)=2;
  assert (select count(*) from public.doctors)=6;
  assert (select count(*) from public.patients)=5;
  assert (select count(*) from public.doctor_hospital_affiliations)=16;
  assert (select count(*) from public.doctor_hospital_affiliations where status='pending')=8;
  assert (select count(*) from public.doctor_verifications where status='pending')=1;
  assert (select count(*) from public.access_sessions)=2;
  assert (select count(*) from public.emergency_access_logs)=2;
  assert (select count(*) from public.audit_logs)=6;
  assert not exists(select from public.access_sessions where ended_at is null);
  assert not exists(select from carelink_private.logins);
  assert not exists(select from public.profiles where email not like '%@carelink.invalid');
  select d.id into strict samira from public.doctors d join public.profiles p on p.id=d.user_id
    where p.full_name='Dr. Samira Khan';
  select p.id into strict patient from public.patients p join public.profiles u on u.id=p.user_id
    where p.carelink_id='CL-DEMO-0042' and u.full_name='Amina Yusuf';
  select id into strict city from public.hospitals where name='City General';
  select id into strict clinic from public.clinic_locations where name='West End Clinic';
  assert public.has_doctor_privilege(samira,'hospital',city);
  assert public.has_doctor_privilege(samira,'clinic',clinic);
  assert (select count(*) from public.hospitals h join public.role_assignments r
    on r.context_id=h.id and r.role='hospital_admin' and r.status='active')=3;
  assert (select count(*) from public.emergency_access_logs e
    join public.access_sessions s on s.id=e.session_id join public.doctors d on d.user_id=s.doctor_user_id
    where d.id=samira and s.context_id=city and s.patient_id=patient and e.outcome_at>s.ended_at)=2;
  select user_id into strict admin from public.role_assignments where role='main_admin';
  insert into auth.sessions(id,user_id) values(admin_session,admin);
  attempt := public.a_begin_login('admin@carelink.invalid','admin','main_admin');
  assert public.a_finish_login((attempt->>'attempt')::uuid,admin,admin_session)->>'ok'='true';
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin,'session_id',admin_session)::text,true);
  set local role authenticated;
  assert public.verify_audit_chain(null,null)->>'intact'='true';
  reset role;
end $$;
rollback;
