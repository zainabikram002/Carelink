-- Rollback-only isolated verification for the post-signing evidence check.
begin;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('20000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

insert into auth.users (id,email,email_confirmed_at)
values (pg_temp.uid(1),'evidence-admin@carelink.invalid',now()),
       (pg_temp.uid(4),'evidence-doctor@carelink.invalid',now());
insert into auth.sessions (id,user_id) values (pg_temp.uid(101),pg_temp.uid(1));
insert into public.profiles (id,full_name,email)
values (pg_temp.uid(1),'Evidence Admin','evidence-admin@carelink.invalid'),
       (pg_temp.uid(4),'Evidence Doctor','evidence-doctor@carelink.invalid');
insert into public.role_assignments (user_id,role,status)
values (pg_temp.uid(1),'main_admin','active');
insert into public.doctors (id,user_id,registration_number)
values (pg_temp.uid(2),pg_temp.uid(4),'EVIDENCE-TEST');
insert into public.doctor_verifications (id,doctor_id,status,licence_path,degree_path)
values (pg_temp.uid(3),pg_temp.uid(2),'pending',pg_temp.uid(4)::text||'/licence.pdf',
  pg_temp.uid(4)::text||'/degree.pdf');
insert into carelink_private.doctor_evidence (doctor_id,photo_path,specialty)
values (pg_temp.uid(2),pg_temp.uid(4)::text||'/photo.png','Synthetic');

set local role service_role;
do $$ declare a jsonb;
begin
  a:=public.a_begin_login('evidence-admin@carelink.invalid','admin','main_admin');
  assert a ? 'attempt';
  assert public.a_finish_login((a->>'attempt')::uuid,pg_temp.uid(1),pg_temp.uid(101))->>'ok'='true';
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.uid(1),
  'session_id',pg_temp.uid(101),'role','authenticated')::text,true);
do $$
begin
  assert public.a_admin_doctor_evidence_path(pg_temp.uid(3),'licence')=
    pg_temp.uid(4)::text||'/licence.pdf';
  assert public.a_admin_confirm_doctor_evidence_path(pg_temp.uid(3),'licence',
    pg_temp.uid(4)::text||'/licence.pdf');
  begin
    perform public.a_admin_confirm_doctor_evidence_path(pg_temp.uid(3),'licence',
      pg_temp.uid(4)::text||'/changed.pdf');
    raise exception 'Changed evidence object confirmed';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  assert not has_function_privilege('anon',
    'public.a_admin_confirm_doctor_evidence_path(uuid,text,text)','EXECUTE');
  assert not has_function_privilege('service_role',
    'public.a_admin_confirm_doctor_evidence_path(uuid,text,text)','EXECUTE');
end $$;
reset role;

-- Closing the case after the first lookup must deny confirmation.
update public.doctor_verifications set status='approved' where id=pg_temp.uid(3);
set local role authenticated;
do $$
begin
  begin
    perform public.a_admin_confirm_doctor_evidence_path(pg_temp.uid(3),'licence',
      pg_temp.uid(4)::text||'/licence.pdf');
    raise exception 'Closed evidence case confirmed';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
end $$;
reset role;
update public.doctor_verifications set status='pending' where id=pg_temp.uid(3);

update public.profiles set account_status='suspended' where id=pg_temp.uid(1);
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.uid(1),
  'session_id',pg_temp.uid(101),'role','authenticated')::text,true);
do $$
begin
  begin
    perform public.a_admin_confirm_doctor_evidence_path(pg_temp.uid(3),'licence',
      pg_temp.uid(4)::text||'/licence.pdf');
    raise exception 'Suspended admin confirmed evidence';
  -- require_login rejects a suspended profile before checking its role.
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED',sqlerrm; end;
end $$;
reset role;

do $$ begin
  assert (select count(*) from public.audit_logs
    where action='verification.evidence_viewed' and actor_user_id=pg_temp.uid(1))=1;
  assert (select count(*) from public.audit_logs
    where action='verification.evidence_delivery_confirmed' and actor_user_id=pg_temp.uid(1))=1;
end $$;
rollback;
