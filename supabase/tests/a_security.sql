-- Run as migration owner after all A migrations in a disposable test database. Each fixture
-- uses a separate Auth session and tests execute with the actual database grants.
begin;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.claims(n int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.uid(n),
    'session_id',pg_temp.uid(100+n),'role','authenticated')::text,true)::text
$$;
create function pg_temp.reject_file_url_audit() returns trigger language plpgsql as $$
begin
  if new.action='file.url_issued' then raise exception 'synthetic attachment audit failure'; end if;
  return new;
end $$;

insert into auth.users (id) select pg_temp.uid(n) from generate_series(1,9) n;
insert into auth.sessions (id,user_id) select pg_temp.uid(100+n),pg_temp.uid(n) from generate_series(1,9) n;
insert into public.profiles (id,full_name,email)
  select pg_temp.uid(n),'Test ' || n,'demo' || n || '@carelink.invalid' from generate_series(1,9) n;
insert into public.hospitals (id,name,verification_status,account_status)
values (pg_temp.uid(30),'Test City','approved','active'), (pg_temp.uid(31),'Test Central','approved','active');
insert into public.laboratories (id,name,verification_status,account_status)
values (pg_temp.uid(32),'Lab','approved','active');
insert into public.role_assignments (user_id,role,status,context_type,context_id) values
  (pg_temp.uid(1),'patient','active',null,null), (pg_temp.uid(2),'patient','active',null,null),
  (pg_temp.uid(3),'doctor','active',null,null), (pg_temp.uid(3),'patient','active',null,null),
  (pg_temp.uid(3),'main_admin','active',null,null),
  (pg_temp.uid(4),'hospital_admin','active','hospital',pg_temp.uid(30)),
  (pg_temp.uid(5),'main_admin','active',null,null),
  (pg_temp.uid(6),'lab_staff','active','laboratory',pg_temp.uid(32)),
  (pg_temp.uid(7),'patient','active',null,null), (pg_temp.uid(8),'patient','inactive',null,null),
  (pg_temp.uid(9),'patient','active',null,null);
update profiles set account_status='suspended' where id=pg_temp.uid(7);
insert into public.doctors(id,user_id,registration_number) values (pg_temp.uid(33),pg_temp.uid(3),'TEST');
insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path)
  values(pg_temp.uid(33),'pending',pg_temp.uid(3)::text||'/licence.pdf',pg_temp.uid(3)::text||'/degree.pdf');
insert into carelink_private.doctor_evidence(doctor_id,photo_path,specialty)
  values(pg_temp.uid(33),pg_temp.uid(3)::text||'/photo.png','General');
insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status)
  values(pg_temp.uid(33),pg_temp.uid(30),pg_temp.uid(3),'approved');
insert into public.patients(id,user_id,carelink_id,identity_hash)
  select pg_temp.uid(40+n),pg_temp.uid(n),'CL-TEST-' || n,sha256(convert_to(n::text,'UTF8'))
  from generate_series(1,3) n;
-- Seed only the synthetic patient inside this rollback-only test transaction.
do $fixture$
begin
  if to_regclass('carelink_private.b_demo_allergy_allowlist') is not null then
    insert into carelink_private.b_demo_allergy_allowlist(patient_id,allergy_tags)
      values(pg_temp.uid(41),'["demo-penicillin-allergy"]');
    insert into public.b_medical_records(patient_id,record_type,record_source,event_date,title,author_user_id,visibility)
      values(pg_temp.uid(41),'imaging','lab_submitted',now(),'Synthetic scan',pg_temp.uid(6),'shared'),
            (pg_temp.uid(41),'imaging','lab_submitted',now(),'Private scan',pg_temp.uid(6),'private');
    insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,author_user_id,visibility,review_status)
      values(pg_temp.uid(690),pg_temp.uid(41),'lab','patient_uploaded',now(),'Test upload',pg_temp.uid(1),'shared','unreviewed');
    insert into public.b_record_attachments(storage_bucket,record_id,object_path,file_mime,file_bytes,file_sha256)
      values('medical-files',pg_temp.uid(690),pg_temp.uid(41)::text||'/example.pdf','application/pdf',5,repeat('8',64));
  end if;
end $fixture$;
create function pg_temp.bind(n int, website text, wanted public.user_role) returns jsonb
language plpgsql as $$
declare reservation jsonb;
begin
  reservation := public.a_begin_login('demo' || n || '@carelink.invalid',website,wanted);
  if reservation ? 'code' then return reservation; end if;
  return public.a_finish_login((reservation->>'attempt')::uuid,pg_temp.uid(n),pg_temp.uid(100+n));
end $$;

set local role service_role;
do $$
declare result jsonb;
begin
  assert pg_temp.bind(1,'admin','patient')->>'code' = 'UNAUTHENTICATED';
  assert pg_temp.bind(1,'admin','main_admin')->>'code' = 'UNAUTHENTICATED';
  assert pg_temp.bind(7,'portal','patient')->>'code' = 'ACCOUNT_SUSPENDED';
  assert pg_temp.bind(8,'portal','patient')->>'code' = 'UNAUTHENTICATED';
  for i in 1..5 loop
    result := public.a_begin_login('demo9@carelink.invalid','portal','patient');
    assert result ? 'attempt';
    assert public.a_finish_login((result->>'attempt')::uuid,null,null)->>'code' = 'UNAUTHENTICATED';
  end loop;
  assert pg_temp.bind(9,'portal','patient')->>'code' = 'RATE_LIMITED';
  assert pg_temp.bind(1,'portal','patient')->>'ok' = 'true';
  assert pg_temp.bind(2,'portal','patient')->>'ok' = 'true';
  assert pg_temp.bind(3,'portal','doctor')->>'ok' = 'true';
  assert pg_temp.bind(4,'admin','hospital_admin')->>'ok' = 'true';
  assert pg_temp.bind(5,'admin','main_admin')->>'ok' = 'true';
  assert pg_temp.bind(6,'portal','lab_staff')->>'ok' = 'true';
end $$;
reset role;
do $$
begin
  assert exists(select from audit_logs where actor_user_id=pg_temp.uid(7) and action='auth.login_blocked');
  assert not has_function_privilege('authenticated','public.a_begin_login(text,text,user_role)','EXECUTE');
  assert not has_function_privilege('authenticated','public.a_finish_login(uuid,uuid,uuid)','EXECUTE');
  assert not has_function_privilege('anon','public.a_session_state(text,boolean)','EXECUTE');
  assert not has_function_privilege('authenticated','public.log_audit(text,text,uuid,jsonb,uuid,user_role)','EXECUTE');
  assert not has_function_privilege('authenticated','public.notify(uuid,text,text,text,text,uuid,text)','EXECUTE');
  assert not has_table_privilege('authenticated','public.audit_logs','SELECT, INSERT, UPDATE, DELETE');
end $$;
select public.notify(pg_temp.uid(1),'test','New item','See your inbox','sample',null,'event1');
select public.notify(pg_temp.uid(1),'test','New item','See your inbox','sample',null,'event1');
select public.notify(pg_temp.uid(2),'test','New item','See your inbox','sample',null,'event1');
update public.notifications set id=pg_temp.uid(51) where user_id=pg_temp.uid(2);

set local role authenticated;
do $$
begin
  perform pg_temp.claims(8);
  assert (select count(*) from public.profiles) = 0, 'Unbound JWT';
  begin
    perform public.resolve_active_role('patient');
    raise exception 'Direct Auth login granted app access';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED',sqlerrm; end;
  perform pg_temp.claims(1);
  assert (select count(*) from public.profiles) = 1;
  assert (select count(*) from public.notifications) = 1;
  begin
    perform public.mark_notification_read(pg_temp.uid(51));
    raise exception 'Cross-account notification update';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform public.mark_all_notifications_read();
  assert (select count(*) from public.notifications where read_at is not null) = 1;
  perform public.record_consent(pg_temp.uid(1),'privacy','v6');
  perform public.record_consent(pg_temp.uid(1),'privacy','v6');
  assert (select count(*) from public.consents) = 1;
  perform pg_temp.claims(2);
  assert (select count(*) from public.consents) = 0;
  assert (select count(*) from public.notifications where read_at is null) = 1;
  perform pg_temp.claims(3);
  assert public.a_session_state('portal',true)->'active'->>'role' = 'doctor';
  assert not (public.a_session_state('portal')->'roles' ? 'main_admin');
  begin
    perform public.switch_role_context('main_admin',null,null);
    raise exception 'Wrong-site role switch';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform public.switch_role_context('doctor','hospital',pg_temp.uid(30));
    raise exception 'Pending licence';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(4);
  begin
    perform public.switch_role_context('hospital_admin','hospital',pg_temp.uid(31));
    raise exception 'Tenant switch';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(6);
  assert public.resolve_active_role('lab_staff')->>'ctxType' = 'laboratory';
  begin
    perform public.verify_audit_chain(null,null);
    raise exception 'Audit check without admin';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
end $$;
reset role;
update public.doctor_verifications set id=pg_temp.uid(70) where doctor_id=pg_temp.uid(33);
set local role authenticated;
do $$ begin
  assert not has_function_privilege('anon','public.a_admin_doctor_evidence_path(uuid,text)','EXECUTE');
  assert not has_function_privilege('service_role','public.a_admin_doctor_evidence_path(uuid,text)','EXECUTE');
  perform pg_temp.claims(4);
  begin
    perform public.a_admin_doctor_evidence_path(pg_temp.uid(70),'licence');
    raise exception 'Hospital admin read doctor evidence';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(3);
  begin
    perform public.a_admin_doctor_evidence_path(pg_temp.uid(70),'licence');
    raise exception 'Doctor read evidence through admin endpoint';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(5);
  assert public.a_admin_doctor_evidence_path(pg_temp.uid(70),'licence')=pg_temp.uid(3)::text||'/licence.pdf';
  assert public.a_admin_doctor_evidence_path(pg_temp.uid(70),'degree')=pg_temp.uid(3)::text||'/degree.pdf';
  assert public.a_admin_doctor_evidence_path(pg_temp.uid(70),'photo')=pg_temp.uid(3)::text||'/photo.png';
  begin
    perform public.a_admin_doctor_evidence_path(pg_temp.uid(70),'patient-record');
    raise exception 'Unknown evidence kind accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.audit_logs where action='verification.evidence_viewed'
    and actor_user_id=pg_temp.uid(5) and entity_id=pg_temp.uid(70))=3;
end $$;
insert into public.hospitals(id,name) values(pg_temp.uid(71),'Pending hospital');
insert into public.laboratories(id,name,account_status) values(pg_temp.uid(72),'Blocked lab','suspended');
insert into public.org_verifications(id,hospital_id,laboratory_id,document_path) values
  (pg_temp.uid(73),pg_temp.uid(71),null,'test'),(pg_temp.uid(74),null,pg_temp.uid(72),'test');
set local role authenticated;
do $$ begin
  perform pg_temp.claims(4);
  begin
    perform public.review_verification('doctor',pg_temp.uid(70),'approve','');
    raise exception 'Hospital admin approved a licence';
  exception when raise_exception then assert sqlerrm='FORBIDDEN', sqlerrm; end;
  perform pg_temp.claims(5);
  assert public.review_verification('doctor',pg_temp.uid(70),'approve','')->>'status'='approved';
  begin
    perform public.review_verification('doctor',pg_temp.uid(70),'reject','Repeated decision');
    raise exception 'Overwritten decision';
  exception when raise_exception then assert sqlerrm='INVALID_TRANSITION', sqlerrm; end;
  perform public.review_verification('hospital',pg_temp.uid(73),'approve','');
  perform public.review_verification('laboratory',pg_temp.uid(74),'approve','');
end $$;
reset role;
do $$ begin
  assert exists(select from public.hospitals where id=pg_temp.uid(71) and account_status='active');
  assert exists(select from public.laboratories where id=pg_temp.uid(72) and account_status='suspended');
  assert exists(select from public.notifications where user_id=pg_temp.uid(3) and type='verification.doctor_approved');
end $$;
set local role authenticated;
select pg_temp.claims(3);
select public.switch_role_context('doctor','hospital',pg_temp.uid(30));
reset role;

-- The clinical context bridge is internal to checked B/C routines.
create function pg_temp.no_clinical_access(p uuid, op text) returns void language plpgsql as $$
begin
  perform public.c_clinical_context(p,op);
  raise exception 'Unexpected clinical grant';
exception when raise_exception then assert sqlerrm in ('FORBIDDEN','NO_ACTIVE_SESSION'),sqlerrm;
end $$;
do $$ begin
  assert not has_function_privilege('authenticated','public.c_clinical_context(uuid,text)','EXECUTE');
  assert not has_function_privilege('authenticated','public.c_clinical_event(text,jsonb)','EXECUTE');
  perform pg_temp.claims(1);
  assert public.c_clinical_context(pg_temp.uid(41),'medications_read')->>'role'='patient';
  perform pg_temp.no_clinical_access(pg_temp.uid(42),'medications_read');
  perform pg_temp.no_clinical_access(pg_temp.uid(41),'clinical_write');
  for i in 4..6 loop
    perform pg_temp.claims(i);
    perform pg_temp.no_clinical_access(pg_temp.uid(41),'medications_read');
  end loop;
  perform pg_temp.claims(3);
  perform pg_temp.no_clinical_access(pg_temp.uid(41),'clinical_write');
end $$;

-- Exercise C's real draft RPCs when installed. A alone must fail closed.
do $$
declare
  ctx jsonb := jsonb_build_object('type','hospital','id',pg_temp.uid(30));
  booking uuid;
  grant_data jsonb;
  marker uuid;
  sample jsonb := '{"drug":"amoxicillin","strength":"demo","dose":"demo","route":"demo",
    "frequency":"demo","duration":"demo","startDate":"2026-12-18"}';
  outcome text;
  n integer := 0;
begin
  assert not has_function_privilege('authenticated','public.c_booking_event(text,jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.c_booking_context()','EXECUTE');
  assert public.c_booking_context()->>'doctorId'=pg_temp.uid(33)::text;
  begin
    perform public.request_access(pg_temp.uid(41)::text,'appointment','Test',ctx);
    raise exception 'Patient ID accepted as booking';
  exception when raise_exception then assert sqlerrm='NO_ACTIVE_SESSION',sqlerrm; end;
  if to_regclass('public.appointments') is null then return; end if;
  foreach outcome in array array['cancelled','completed','no_show'] loop
    n := n+1;
    insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
      values(pg_temp.uid(300+n),pg_temp.uid(33),pg_temp.uid(30),
        now()+make_interval(hours=>n+3),now()+make_interval(hours=>n+3,mins=>30));
    perform pg_temp.claims(1);
    assert exists(select from jsonb_array_elements(public.c_bookable_providers()) entry
      where entry->>'doctorId'=pg_temp.uid(33)::text and entry#>>'{location,id}'=pg_temp.uid(30)::text
        and not entry ?| array['email','phone','registrationNumber']);
    booking := (public.book_appointment(pg_temp.uid(300+n),pg_temp.uid(41),'Test','Synthetic purpose')->>'id')::uuid;
    assert not exists(select from public.access_sessions where appointment_id=booking);
    perform pg_temp.claims(4);
    assert exists(select from jsonb_array_elements(public.list_appointments()) item
      where item->>'id'=booking::text and item->>'patientId'='Masked'
        and item->>'purpose'='' and item->>'visitType'='' and not item ? 'cancellationReason');
    assert exists(select from jsonb_array_elements(public.list_appointment_slots(pg_temp.uid(33),pg_temp.uid(30))) item
      where item->>'id'=pg_temp.uid(300+n)::text and not item ? 'patientId');
    begin
      perform public.list_appointment_slots(pg_temp.uid(33),pg_temp.uid(31));
      raise exception 'Foreign hospital slots disclosed';
    exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
    perform pg_temp.claims(3);
    begin
      perform public.request_access(booking::text,'appointment','Test',ctx||jsonb_build_object('id',pg_temp.uid(31)));
      raise exception 'Foreign workplace';
    exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
    if n>1 then
      -- Move the synthetic slot through both sides of the permitted window.
      update public.appointment_slots set starts_at=now()+interval '25 hours',
        ends_at=now()+interval '26 hours' where id=pg_temp.uid(300+n);
      begin
        perform public.request_access(booking::text,'appointment','Test',ctx);
        raise exception 'Too early';
      exception when raise_exception then assert sqlerrm='ACCESS_EXPIRED',sqlerrm; end;
      update public.appointment_slots set starts_at=now()-interval '25 hours',
        ends_at=now()-interval '24 hours' where id=pg_temp.uid(300+n);
      begin
        perform public.request_access(booking::text,'appointment','Test',ctx);
        raise exception 'Too late';
      exception when raise_exception then assert sqlerrm='ACCESS_EXPIRED',sqlerrm; end;
      update public.appointment_slots set starts_at=now()-make_interval(hours=>n),
        ends_at=now()-make_interval(hours=>n)+interval '30 minutes' where id=pg_temp.uid(300+n);
    end if;
    set local role authenticated;
    grant_data := public.request_access(booking::text,'appointment','Test',ctx);
    begin
      perform public.request_access(booking::text,'appointment','Test',ctx);
      raise exception 'Duplicate appointment session';
    exception when raise_exception then assert sqlerrm='DUPLICATE_ACTIVE_REQUEST',sqlerrm; end;
    reset role;
    assert grant_data->>'patientId'=pg_temp.uid(41)::text and grant_data->>'scope'='shared';
    if n=1 and to_regprocedure('public.b_get_my_attachment_location(uuid,uuid,uuid)') is not null
       and exists(select from public.b_record_attachments where record_id=pg_temp.uid(690)) then
      declare attachment_id uuid; prepared jsonb; metadata jsonb; consumed jsonb; ticket uuid; original_expiry timestamptz; original_start timestamptz; other_booking uuid; other_grant uuid;
      begin
        select id into strict attachment_id from public.b_record_attachments where record_id=pg_temp.uid(690);
        perform pg_temp.claims(3);
        set local role authenticated;
        begin
          perform public.b_get_my_attachment_location(attachment_id,(grant_data->>'id')::uuid,pg_temp.uid(30));
          raise exception 'Disabled doctor received a ticket';
        exception when insufficient_privilege then assert sqlerrm='ATTACHMENT_UNAVAILABLE'; end;
        reset role;
        assert not exists(select from carelink_private.b_attachment_download_grants where user_id=pg_temp.uid(3));
        assert not has_table_privilege('authenticated','carelink_private.a_doctor_report_gate','UPDATE');
        -- Owner-only switch in this rollback-only test transaction.
        update carelink_private.a_doctor_report_gate set enabled=true;
        set local role authenticated;
        metadata:=public.b_list_authorized_report_attachments(
          pg_temp.uid(41),(grant_data->>'id')::uuid,pg_temp.uid(30),pg_temp.uid(690));
        assert metadata->>'patientId'=pg_temp.uid(41)::text
          and metadata->>'sessionId'=grant_data->>'id'
          and metadata->>'workplaceId'=pg_temp.uid(30)::text
          and jsonb_array_length(metadata->'files')=1;
        assert not (metadata ? 'path') and not (metadata ? 'bucket')
          and not exists(select from jsonb_array_elements(metadata->'files') as f(value)
            where f.value ? 'path' or f.value ? 'bucket' or f.value ? 'object_path');
        prepared:=public.b_get_my_attachment_location(attachment_id,(grant_data->>'id')::uuid,pg_temp.uid(30));
        assert not (prepared ? 'path') and not (prepared ? 'bucket') and prepared->>'ticket' is not null;
        ticket:=(prepared->>'ticket')::uuid;
        begin
          perform public.b_get_my_attachment_location(attachment_id,pg_temp.uid(99),pg_temp.uid(30));
          raise exception 'Unselected chart grant was accepted';
        exception when insufficient_privilege then null; end;
        begin
          perform public.b_get_my_attachment_location(attachment_id,(grant_data->>'id')::uuid,pg_temp.uid(31));
          raise exception 'Changed workplace was accepted';
        exception when insufficient_privilege then null; end;
        reset role;
        -- Two appointments for one patient. The older live grant cannot
        -- substitute for the selected grant, even in the same workplace.
        begin
          insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
            values(pg_temp.uid(399),pg_temp.uid(33),pg_temp.uid(30),now()+interval '9 hours',now()+interval '9 hours 30 minutes');
          perform pg_temp.claims(1);
          other_booking:=(public.book_appointment(pg_temp.uid(399),pg_temp.uid(41),'Test','Second visit')->>'id')::uuid;
          perform pg_temp.claims(3);
          other_grant:=(public.request_access(other_booking::text,'appointment','Test',ctx)->>'id')::uuid;
          update public.access_sessions set started_at=now()-interval '1 minute' where id=other_grant;
          assert (select carelink_private.usable(x) from public.access_sessions x where id=other_grant);
          set local role authenticated;
          begin
            perform public.b_get_my_attachment_location(attachment_id,other_grant,pg_temp.uid(30));
            raise exception 'Different live appointment accepted';
          exception when insufficient_privilege then null; end;
          -- Roll back only the second appointment and its chart signal.
          raise sqlstate 'Z3701';
        exception when sqlstate 'Z3701' then null; end;
        update carelink_private.logins set ended_at=statement_timestamp() where id=pg_temp.uid(103);
        set local role service_role;
        perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
        begin
          perform public.b_consume_attachment_download_ticket(ticket);
          raise exception 'Ended login consumed a ticket';
        exception when insufficient_privilege then null; end;
        reset role;
        update carelink_private.logins set ended_at=null where id=pg_temp.uid(103);
        select started_at,expires_at into strict original_start,original_expiry from public.access_sessions where id=(grant_data->>'id')::uuid;
        update public.access_sessions set started_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute'
          where id=(grant_data->>'id')::uuid;
        set local role service_role;
        perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
        begin
          perform public.b_consume_attachment_download_ticket(ticket);
          raise exception 'Expired appointment session consumed a ticket';
        exception when insufficient_privilege then null; end;
        reset role;
        update public.access_sessions set started_at=original_start,expires_at=original_expiry where id=(grant_data->>'id')::uuid;
        update carelink_private.a_doctor_report_gate set enabled=false;
        set local role service_role;
        perform set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
        begin
          perform public.b_consume_attachment_download_ticket(ticket);
          raise exception 'Disabled doctor ticket was exchanged';
        exception when insufficient_privilege then assert sqlerrm='ATTACHMENT_UNAVAILABLE'; end;
        reset role;
        update carelink_private.a_doctor_report_gate set enabled=true;
        set local role service_role;
        consumed:=public.b_consume_attachment_download_ticket(ticket);
        assert consumed->>'sessionId'=grant_data->>'id' and consumed->>'workplaceId'=pg_temp.uid(30)::text;
        reset role;
        update carelink_private.a_doctor_report_gate set enabled=false;
        perform pg_temp.claims(3);
        set local role authenticated;
        begin
          perform public.b_confirm_my_attachment_download(ticket);
          raise exception 'Disabled doctor confirmed a ticket';
        exception when insufficient_privilege then assert sqlerrm='ATTACHMENT_UNAVAILABLE'; end;
        reset role;
        update carelink_private.a_doctor_report_gate set enabled=true;
        update public.b_medical_records set visibility='private' where id=pg_temp.uid(690);
        perform pg_temp.claims(3);
        set local role authenticated;
        begin
          perform public.b_confirm_my_attachment_download(ticket);
          raise exception 'Privacy-revoked record was confirmed';
        exception when insufficient_privilege then null; end;
        reset role;
        update public.b_medical_records set visibility='shared' where id=pg_temp.uid(690);
        execute 'create trigger reject_file_url_audit before insert on public.audit_logs for each row execute function pg_temp.reject_file_url_audit()';
        perform pg_temp.claims(3);
        set local role authenticated;
        begin
          perform public.b_confirm_my_attachment_download(ticket);
          raise exception 'Audit failure was accepted';
        exception when raise_exception then
          if sqlerrm<>'synthetic attachment audit failure' then raise; end if;
        end;
        reset role;
        execute 'drop trigger reject_file_url_audit on public.audit_logs';
        perform pg_temp.claims(3);
        set local role authenticated;
        perform public.b_confirm_my_attachment_download(ticket);
        begin
          perform public.b_confirm_my_attachment_download(ticket);
          raise exception 'Ticket confirmation replay was accepted';
        exception when insufficient_privilege then null; end;
        reset role;
        assert (select count(*)=1 from public.audit_logs as audit
          where entity_id=attachment_id and action='file.url_issued' and actor_user_id=pg_temp.uid(3)
            and audit.metadata->>'sessionId'=grant_data->>'id');
        update carelink_private.a_doctor_report_gate set enabled=false;
      end;
    end if;
    assert public.c_clinical_context(pg_temp.uid(41),'clinical_write')->>'sessionId'=grant_data->>'id';
    assert public.c_clinical_context(pg_temp.uid(41),'chart_read')->>'sessionId'=grant_data->>'id';
    perform pg_temp.no_clinical_access(pg_temp.uid(42),'report_read');
    begin
      perform public.c_clinical_event('patient.chart_read',jsonb_build_object(
        'patientId',pg_temp.uid(41),'sessionId',pg_temp.uid(99)));
      raise exception 'Accepted wrong session';
    exception when raise_exception then assert sqlerrm='NO_ACTIVE_SESSION',sqlerrm; end;
    if to_regprocedure('public.c_get_patient_chart(uuid,uuid)') is not null then
      if to_regclass('public.b_medical_records') is not null then
        assert (select count(*)=1 and bool_and(item->>'title'='Synthetic scan')
          from jsonb_array_elements(public.c_get_patient_chart(pg_temp.uid(41),(grant_data->>'id')::uuid)->'records') item
          where item->>'kind'='imaging');
      else
        perform public.c_get_patient_chart(pg_temp.uid(41),(grant_data->>'id')::uuid);
      end if;
      assert exists(select from public.audit_logs where action='patient.chart_read'
        and metadata->>'sessionId'=grant_data->>'id' and entity_id=pg_temp.uid(41));
    end if;
    perform pg_temp.no_clinical_access(pg_temp.uid(42),'clinical_write');
    if n=1 and to_regclass('public.a_chart_signal') is not null and to_regclass('public.b_medical_records') is not null then
      assert not has_function_privilege('anon','public.a_chart_revision(uuid)','execute');
      set local role authenticated;
      marker := (public.a_chart_revision((grant_data->>'id')::uuid)->>'revision')::uuid;
      assert marker is not null and marker <> (grant_data->>'id')::uuid;
      assert public.a_chart_revision(pg_temp.uid(99)) is null;
      reset role;
      assert not has_table_privilege('anon','public.a_chart_signal','select');
      assert not has_table_privilege('authenticated','public.a_chart_signal','insert,update,delete');
      if exists(select from pg_publication where pubname='supabase_realtime') then
        assert exists(select from pg_publication_tables where pubname='supabase_realtime'
          and schemaname='public' and tablename='a_chart_signal');
      end if;
      insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,author_user_id,visibility)
        values(pg_temp.uid(695),pg_temp.uid(41),'lab','patient_uploaded',now(),'Privacy example',pg_temp.uid(1),'shared');
      perform pg_temp.claims(1);
      set local role authenticated;
      perform public.b_set_my_record_visibility(pg_temp.uid(695),'private');
      -- No signal or version is visible to either patient, either admin, or lab staff.
      for other_actor in 1..6 loop
        if other_actor=3 then continue; end if;
        perform pg_temp.claims(other_actor);
        assert not exists(select from public.a_chart_signal);
        assert public.a_chart_revision((grant_data->>'id')::uuid) is null;
      end loop;
      perform set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.uid(3),
        'session_id',pg_temp.uid(101),'role','authenticated')::text,true);
      assert not exists(select from public.a_chart_signal);
      assert public.a_chart_revision((grant_data->>'id')::uuid) is null;
      perform pg_temp.claims(3);
      assert public.a_chart_revision((grant_data->>'id')::uuid)->>'id' = marker::text;
      assert public.a_chart_revision((grant_data->>'id')::uuid)->>'revision' <> marker::text;
      select revision into strict marker from public.a_chart_signal;
      assert public.a_chart_revision((grant_data->>'id')::uuid)->>'revision' = marker::text;
      reset role;
      if to_regprocedure('public.c_get_patient_chart(uuid,uuid)') is not null then
        assert not exists(select from jsonb_array_elements(public.c_get_patient_chart(pg_temp.uid(41),
          (grant_data->>'id')::uuid)->'records') r where r->>'id'=pg_temp.uid(695)::text);
      end if;
      perform pg_temp.claims(1);
      set local role authenticated;
      perform public.b_set_my_record_visibility(pg_temp.uid(695),'shared');
      perform pg_temp.claims(3);
      assert exists(select from public.a_chart_signal where revision<>marker);
      select revision into strict marker from public.a_chart_signal;
      perform pg_temp.claims(1);
      perform public.b_quarantine_my_record(pg_temp.uid(695),'Incorrect association');
      perform pg_temp.claims(3);
      assert exists(select from public.a_chart_signal where revision<>marker);
      select revision into strict marker from public.a_chart_signal;
      reset role;
    end if;
    if n=1 and to_regprocedure('public.check_prescription_safety(uuid,text,text)') is not null then
      set local role authenticated;
      assert public.check_prescription_safety(pg_temp.uid(41),'amoxicillin','demo')->0->>'severity'='severe';
      begin
        perform public.create_prescription(pg_temp.uid(41),sample,null);
        raise exception 'Missing override';
      exception when raise_exception then assert sqlerrm='OVERRIDE_REQUIRED',sqlerrm; end;
      perform public.create_prescription(pg_temp.uid(41),sample,'Synthetic override explanation');
      if to_regclass('public.b_medical_records') is null then
        assert public.get_active_medications(pg_temp.uid(41))='[]'::jsonb;
      else
        assert jsonb_array_length(public.get_active_medications(pg_temp.uid(41)))=1
          and public.get_active_medications(pg_temp.uid(41))->0->>'drug'='Amoxicillin (demo)';
        declare
          consultation uuid;
          prescription uuid:=(public.get_active_medications(pg_temp.uid(41))->0->>'id')::uuid;
          report jsonb;
        begin
          assert jsonb_array_length(public.b_list_doctor_timeline(pg_temp.uid(41),'{"type":"imaging"}',1)->'items')=1;
          begin
            perform public.create_medical_record(pg_temp.uid(41),'consultation',
              '{"date":"2026-12-19","chiefComplaint":"Test"}',ctx||jsonb_build_object('id',pg_temp.uid(31)));
            raise exception 'Wrong workplace accepted';
          exception when insufficient_privilege then assert sqlerrm='NO_ACTIVE_SESSION',sqlerrm; end;
          begin
            perform public.create_medical_record(pg_temp.uid(41),'consultation',
              '{"date":"2026-12-19","chiefComplaint":"Test"}',ctx||jsonb_build_object('userId',pg_temp.uid(3)));
            raise exception 'Browser-supplied actor accepted';
          exception when insufficient_privilege then assert sqlerrm='NO_ACTIVE_SESSION',sqlerrm; end;
          consultation:=(public.create_medical_record(pg_temp.uid(41),'consultation',
              '{"date":"2026-12-19","chiefComplaint":"Test"}',ctx)->>'id')::uuid;
          assert consultation is not null;
          assert public.create_medical_record(pg_temp.uid(41),'diagnosis',
            jsonb_build_object('date','2026-12-19','name','Fictional','consultationId',consultation),ctx)->>'id' is not null;
          report:=public.create_report_review(pg_temp.uid(690),'Test review');
          assert report->>'recordId' is not null;
          assert public.stop_prescription(prescription,'Fictional stop reason')->>'status'='stopped';
          assert public.get_active_medications(pg_temp.uid(41))='[]'::jsonb;
        end;
      end if;
      reset role;
      assert exists(select from public.audit_logs where action='prescription.override'
        and actor_user_id=pg_temp.uid(3) and metadata->>'sessionId'=grant_data->>'id');
      assert not exists(select from public.audit_logs where metadata::text like '%Synthetic override%');
    end if;
    assert public.has_active_access(pg_temp.uid(3),pg_temp.uid(41),'shared');
    assert not public.has_active_access(pg_temp.uid(3),pg_temp.uid(41),'private');
    set local role authenticated;
    if outcome='cancelled' then
      perform pg_temp.claims(1);
      perform public.cancel_appointment(booking,'Synthetic reason');
    else
      perform public.set_appointment_outcome(booking,outcome);
    end if;
    reset role;
    perform pg_temp.claims(3);
    assert not public.has_active_access(pg_temp.uid(3),pg_temp.uid(41),'shared');
    if to_regclass('public.a_chart_signal') is not null then
      set local role authenticated;
      assert public.a_chart_revision((grant_data->>'id')::uuid) is null;
      if n=1 and marker is not null then
        assert exists(select from public.a_chart_signal where revision<>marker);
      end if;
      reset role;
    end if;
    perform pg_temp.no_clinical_access(pg_temp.uid(41),'clinical_write');
    perform pg_temp.no_clinical_access(pg_temp.uid(41),'chart_read');
    assert exists(select from public.access_sessions where appointment_id=booking and ended_at is not null);
    assert (select count(*) from public.notifications where entity_id=booking and type='appointment.'||outcome)=2;
    begin
      perform public.request_access(booking::text,'appointment','Test',ctx);
      raise exception 'Reopened closed appointment';
    exception when raise_exception then assert sqlerrm='NO_ACTIVE_SESSION',sqlerrm; end;
  end loop;
end $$;

-- B/C's internal read helper runs as the migration owner with the caller's JWT.
create function pg_temp.can_read(scope text) returns boolean language sql security definer
set search_path=public,pg_temp as $$
  select public.has_active_access(pg_temp.uid(3),pg_temp.uid(41),$1)
$$;
do $$ begin
  assert not has_function_privilege('authenticated','public.has_active_access(uuid,uuid,text)','EXECUTE');
  assert not has_function_privilege('authenticated','public.a_reap_sessions()','EXECUTE');
  assert not has_table_privilege('authenticated','public.health_card_tokens','SELECT');
  assert not has_table_privilege('authenticated','public.emergency_access_logs','SELECT');
end $$;

set local role authenticated;
do $$
declare
  card jsonb;
  old_card jsonb;
  ref jsonb;
  sid uuid;
  args jsonb := jsonb_build_object('ctx',jsonb_build_object('type','hospital','id',pg_temp.uid(30)),
    'category','critical_trauma','reason','Synthetic test emergency declaration','acknowledged',true);
begin
  perform pg_temp.claims(1);
  begin
    perform public.issue_health_card_token(pg_temp.uid(42));
    raise exception 'Issued for another patient';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  old_card := public.issue_health_card_token(pg_temp.uid(41));
  perform pg_temp.claims(3);
  ref := public.resolve_health_card_token(old_card->>'token');
  assert ref ? 'patientRef' and ref-'patientRef'='{}' and ref->>'patientRef'<>pg_temp.uid(41)::text;
  assert not pg_temp.can_read('summary') and not pg_temp.can_read('shared');
  perform pg_temp.claims(1);
  card := public.issue_health_card_token(pg_temp.uid(41));
  assert card->>'token'<>old_card->>'token';
  perform pg_temp.claims(3);
  begin
    perform public.resolve_health_card_token(old_card->>'token');
    raise exception 'Accepted old QR';
  exception when raise_exception then assert sqlerrm='IDENTITY_MISMATCH',sqlerrm; end;
  begin
    perform public.a_open_emergency(args || ref);
    raise exception 'Accepted pre-rotation scan';
  exception when raise_exception then assert sqlerrm='IDENTITY_MISMATCH',sqlerrm; end;
  begin
    perform public.a_open_emergency(args || jsonb_build_object('patientRef',pg_temp.uid(41)));
    raise exception 'Accepted raw UUID';
  exception when raise_exception then assert sqlerrm='IDENTITY_MISMATCH',sqlerrm; end;
  for i in 1..5 loop
    ref := public.resolve_health_card_token(card->>'token');
    begin
      perform public.a_open_emergency(args || ref || '{"acknowledged":false}');
      raise exception 'Missing acknowledgement';
    exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
    sid := (public.a_open_emergency(args || ref)->>'id')::uuid;
    assert pg_temp.can_read('summary') and not pg_temp.can_read('shared') and not pg_temp.can_read('private');
    begin
      perform public.a_open_emergency(args || ref);
      raise exception 'Replayed patient reference';
    exception when raise_exception then assert sqlerrm='IDENTITY_MISMATCH',sqlerrm; end;
    perform pg_temp.claims(5);
    assert not pg_temp.can_read('summary');
    begin
      perform public.touch_session(sid);
      raise exception 'Admin touching clinical session';
    exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
    perform pg_temp.claims(3);
    perform public.touch_session(sid);
    assert public.expand_emergency_access(sid,'shared','Synthetic second justification')->>'scope'='shared';
    assert pg_temp.can_read('shared') and not pg_temp.can_read('private');
    begin
      perform public.expand_emergency_access(sid,'private','No re-authentication');
      raise exception 'Private access without re-authentication';
    exception when raise_exception then assert sqlerrm='REAUTH_REQUIRED',sqlerrm; end;
    if i<5 then
      perform public.end_access_session(sid);
      assert not pg_temp.can_read('summary') and not pg_temp.can_read('shared');
    end if;
  end loop;
  perform pg_temp.claims(1);
  perform public.revoke_health_card_token((card->>'id')::uuid);
  perform pg_temp.claims(3);
  begin
    perform public.resolve_health_card_token(card->>'token');
    raise exception 'Accepted revoked card';
  exception when raise_exception then assert sqlerrm='IDENTITY_MISMATCH',sqlerrm; end;
end $$;
reset role;


-- Use a fresh password session for the same doctor, plus a distinct doctor login.
insert into auth.sessions(id,user_id) values(pg_temp.uid(203),pg_temp.uid(3));
insert into public.role_assignments(user_id,role,status) values(pg_temp.uid(8),'doctor','active');
insert into public.doctors(user_id,registration_number) values(pg_temp.uid(8),'TEST-OTHER');
do $$
declare
  sid uuid;
  a jsonb;
  event uuid;
begin
  assert not has_function_privilege('authenticated','public.a_confirm_private(uuid,uuid,uuid,text)','EXECUTE');
  perform pg_temp.claims(3);
  assert public.c_clinical_context(pg_temp.uid(41),'medications_read')->>'role'='doctor';
  perform pg_temp.no_clinical_access(pg_temp.uid(41),'chart_read');
  perform pg_temp.no_clinical_access(pg_temp.uid(41),'clinical_write');
  assert not has_function_privilege('authenticated','public.has_private_emergency_access(uuid,uuid,text)','EXECUTE');
  assert pg_temp.bind(8,'portal','doctor')->>'ok'='true';
  select id into strict sid from public.access_sessions where type='emergency' and ended_at is null;
  perform pg_temp.claims(3);
  event := (public.a_emergency_state(sid)->>'eventId')::uuid;
  begin
    perform public.a_submit_emergency_outcome(event,'Premature note');
    raise exception 'Submitted before closure';
  exception when raise_exception then assert sqlerrm='INVALID_TRANSITION',sqlerrm; end;
  a := public.a_begin_login('demo3@carelink.invalid','portal','doctor');
  assert public.a_finish_login((a->>'attempt')::uuid,pg_temp.uid(3),pg_temp.uid(203))->>'ok'='true';
  begin
    perform public.a_confirm_private(pg_temp.uid(108),pg_temp.uid(203),sid,'lab');
    raise exception 'Confirmation for wrong login';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform public.a_confirm_private(pg_temp.uid(103),pg_temp.uid(203),sid,'lab');
  begin
    update carelink_private.private_confirmations set expires_at=now()-interval '1 minute' where session_id=sid;
    perform public.expand_emergency_access(sid,'private','Independent third justification');
    raise exception 'Expired password confirmation';
  exception when raise_exception then assert sqlerrm='REAUTH_REQUIRED',sqlerrm; end;
  set local role authenticated;
  begin
    perform public.expand_emergency_access(sid,'private','Short');
    raise exception 'Short private justification';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
  assert public.expand_emergency_access(sid,'private','Independent third justification')->>'scope'='private';
  assert public.a_emergency_state(sid)->>'privateCategory'='lab';
  reset role;
  assert public.has_private_emergency_access(sid,pg_temp.uid(41),'lab');
  assert not public.has_private_emergency_access(sid,pg_temp.uid(41),'imaging');
  assert not public.has_private_emergency_access(sid,pg_temp.uid(42),'lab');
  assert not pg_temp.can_read('private');
  assert not exists(select from carelink_private.private_confirmations where session_id=sid);
  assert exists(select from public.audit_logs where action='emergency.expand_private' and entity_id=event);
  perform pg_temp.claims(8);
  assert not public.has_private_emergency_access(sid,pg_temp.uid(41),'lab');
  perform pg_temp.claims(3);
end $$;

do $$
declare sid uuid; event_id uuid;
begin
  assert (select count(*) from public.security_flags where kind='emergency_frequency')=2;
  assert (select count(*) from public.notifications where user_id=pg_temp.uid(1) and type='emergency.open')=5;
  assert (select count(*) from public.notifications where user_id=pg_temp.uid(5) and type='emergency.open')=5;
  assert not exists (select from public.notifications where type='emergency.open'
    and (body || title) ~* 'Synthetic|critical_trauma|CL-TEST');
  assert not exists (select from public.audit_logs where metadata::text ~* 'Synthetic|critical_trauma|CL-TEST');
  assert (select count(*) from public.audit_logs where action='emergency.open')=5;
  select id into strict sid from public.access_sessions where ended_at is null;
  select id into strict event_id from public.emergency_access_logs where session_id=sid;
  assert (select expires_at-started_at from public.access_sessions where id=sid)=interval '2 hours';
  update public.access_sessions set last_activity_at=statement_timestamp()-interval '15 minutes' where id=sid;
  assert not pg_temp.can_read('shared');
  begin
    perform public.touch_session(sid);
    raise exception 'Revived idle session';
  exception when raise_exception then assert sqlerrm='ACCESS_EXPIRED',sqlerrm; end;
  update public.access_sessions set started_at=statement_timestamp()-interval '2 hours',
    last_activity_at=statement_timestamp(),expires_at=statement_timestamp() where id=sid;
  assert not pg_temp.can_read('summary');
  assert public.a_reap_sessions()=1;
  assert public.a_reap_sessions()=0;
  assert not public.has_private_emergency_access(sid,pg_temp.uid(41),'lab');
  perform pg_temp.claims(8);
  begin
    perform public.a_submit_emergency_outcome(event_id,'Another doctor');
    raise exception 'Wrong doctor supplied outcome';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(3);
  set local role authenticated;
  assert public.a_emergency_state(sid)->>'status'='closed';
  assert not (public.a_emergency_state(sid) ? 'privateCategory');
  perform public.a_submit_emergency_outcome(event_id,'Synthetic closed outcome');
  assert public.a_emergency_state(sid)->>'noteStatus'='submitted';
  begin
    perform public.a_submit_emergency_outcome(event_id,'Changed note');
    raise exception 'Outcome overwritten';
  exception when raise_exception then assert sqlerrm='INVALID_TRANSITION',sqlerrm; end;
  reset role;
  assert exists(select from public.emergency_access_logs e where e.session_id=sid and e.outcome_note='Synthetic closed outcome');
  assert not exists(select from public.audit_logs where metadata::text like '%Synthetic closed outcome%');
  perform pg_temp.claims(4);
  begin
    perform public.review_emergency_event(event_id,'reviewed_ok','Test review');
    raise exception 'Hospital admin performed platform review';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(5);
  perform public.review_emergency_event(event_id,'flagged','Review required');
  begin
    perform public.review_emergency_event(event_id,'reviewed_ok','Duplicate');
    raise exception 'Overwrote review';
  exception when raise_exception then assert sqlerrm='INVALID_TRANSITION',sqlerrm; end;
  assert exists(select from public.security_flags where kind='emergency_review' and entity_id=event_id);
end $$;

do $$
declare missed uuid; sid uuid;
begin
  select e.id,e.session_id into strict missed,sid from public.emergency_access_logs e
    where e.outcome_at is null limit 1;
  update public.access_sessions set started_at=now()-interval '75 hours',ended_at=now()-interval '74 hours',
    expires_at=now()-interval '73 hours' where id=sid;
  update public.emergency_access_logs set created_at=now()-interval '75 hours' where id=missed;
  perform pg_temp.claims(3);
  assert public.a_emergency_state(sid)->>'noteStatus'='overdue';
  begin
    perform public.a_submit_emergency_outcome(missed,'Late submission');
    raise exception 'Accepted overdue outcome';
  exception when raise_exception then assert sqlerrm='ACCESS_EXPIRED',sqlerrm; end;
  set local role service_role;
  perform public.a_reap_sessions();
  perform public.a_reap_sessions();
  reset role;
  assert (select count(*) from public.security_flags where entity_id=missed and kind='emergency_review_overdue')=1;
  assert (select count(*) from public.security_flags where entity_id=missed and kind='emergency_outcome_overdue')=1;
end $$;

savepoint account_setup;
update auth.users set email='demo1@carelink.invalid',email_confirmed_at=now() where id=pg_temp.uid(1);
do $$
declare
  invitation uuid;
  address text := 'newstaff@carelink.invalid';
begin
  assert not has_function_privilege('authenticated','public.a_finish_setup(uuid,text,text)','EXECUTE');
  assert not has_function_privilege('anon','public.a_reserve_invite(text,uuid,text)','EXECUTE');
  assert not has_function_privilege('authenticated','carelink_private.assign_staff(text,uuid,text,uuid)','EXECUTE');
  perform pg_temp.claims(4);
  set local role authenticated;
  begin
    perform public.a_reserve_invite('hospital',pg_temp.uid(30),address);
    raise exception 'Non-main admin invited staff';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(5);
  begin
    perform public.a_reserve_invite('laboratory',pg_temp.uid(72),address);
    raise exception 'Suspended organization';
  exception when raise_exception then assert sqlerrm='NOT_VERIFIED',sqlerrm; end;
  invitation := public.a_reserve_invite('hospital',pg_temp.uid(30),address);
  begin
    perform public.a_reserve_invite('laboratory',pg_temp.uid(32),address);
    raise exception 'Replaced outstanding invite';
  exception when raise_exception then assert sqlerrm='DUPLICATE_ACTIVE_REQUEST',sqlerrm; end;
  reset role;
  insert into auth.users(id,email) values(pg_temp.uid(90),address);
  assert not public.a_setup_eligible(pg_temp.uid(90),'admin','invite');
  update auth.users set email_confirmed_at=now() where id=pg_temp.uid(90);
  assert not public.a_setup_eligible(pg_temp.uid(90),'portal','invite');
  assert not exists(select from public.role_assignments where user_id=pg_temp.uid(90));
  update public.hospitals set account_status='suspended' where id=pg_temp.uid(30);
  assert not public.a_setup_eligible(pg_temp.uid(90),'admin','invite');
  begin
    perform public.a_finish_setup(pg_temp.uid(90),'admin','invite');
    raise exception 'Organization suspended before acceptance';
  exception when raise_exception then assert sqlerrm='NOT_VERIFIED',sqlerrm; end;
  update public.hospitals set account_status='active' where id=pg_temp.uid(30);
  update carelink_private.staff_invites set expires_at=now()-interval '1 second' where id=invitation;
  assert not public.a_setup_eligible(pg_temp.uid(90),'admin','invite');
  update carelink_private.staff_invites set expires_at=now()+interval '1 hour' where id=invitation;
  set local role service_role;
  assert public.a_setup_eligible(pg_temp.uid(90),'admin','invite');
  perform public.a_finish_setup(pg_temp.uid(90),'admin','invite');
  begin
    perform public.a_finish_setup(pg_temp.uid(90),'admin','invite');
    raise exception 'Reused invitation';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  reset role;
  assert exists(select from public.role_assignments where user_id=pg_temp.uid(90)
    and role='hospital_admin' and context_id=pg_temp.uid(30));
  assert not public.a_setup_eligible(pg_temp.uid(1),'admin','recovery');
  assert public.a_setup_eligible(pg_temp.uid(1),'portal','recovery');
  assert not public.a_recovery_request('unknown@carelink.invalid','portal');
  for i in 1..3 loop
    assert public.a_recovery_request('demo1@carelink.invalid','portal');
  end loop;
  assert not public.a_recovery_request(' DEMO1@carelink.invalid ','portal');
  perform public.a_finish_setup(pg_temp.uid(1),'portal','recovery');
  perform pg_temp.claims(1);
  assert (carelink_private.active_login()).id is null;
  assert exists(select from public.audit_logs where action='auth.password_reset' and entity_id=pg_temp.uid(1));
end $$;
rollback to account_setup;

-- Isolate simulated activity from the clinical session and audit fixtures.
savepoint activity_test;
do $$
declare
  person uuid;
  patient uuid;
  first_patient uuid;
  logged uuid;
  attempt jsonb;
begin
  assert not has_function_privilege('authenticated','carelink_private.record_lab_mismatch()','EXECUTE');
  assert not has_table_privilege('authenticated','public.security_flags','SELECT');
  assert not has_table_privilege('authenticated','carelink_private.ip_secret','SELECT');
  perform pg_temp.claims(1);
  begin
    perform carelink_private.record_lab_mismatch();
    raise exception 'Non-lab match failure';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(6);
  perform carelink_private.record_lab_mismatch();
  update public.auth_attempts set created_at=now()-interval '61 minutes' where kind='lab_identity';
  for i in 1..6 loop
    perform carelink_private.record_lab_mismatch();
    assert (select count(*) from public.security_flags where user_id=pg_temp.uid(6)
      and kind='lab_match_failures')=(case when i>=5 then 1 else 0 end);
  end loop;

  -- Duplicate and stale addresses do not count toward four distinct recent IPs.
  for i in 0..6 loop
    logged := gen_random_uuid();
    insert into auth.sessions(id,user_id,ip)
      values(logged,pg_temp.uid(1),('192.0.2.'||case when i=0 then 99 else greatest(1,i-1) end)::inet);
    attempt := public.a_begin_login('demo1@carelink.invalid','portal','patient');
    assert public.a_finish_login((attempt->>'attempt')::uuid,pg_temp.uid(1),logged)->>'ok'='true';
    if i=0 then
      update carelink_private.logins set created_at=now()-interval '61 minutes' where id=logged;
    end if;
    assert (select count(*) from public.security_flags where user_id=pg_temp.uid(1)
      and kind='login_ip_count')=(case when i>=5 then 1 else 0 end);
  end loop;

  -- The existing emergency sessions all belong to one patient.
  for i in 1..11 loop
    person := gen_random_uuid();
    patient := gen_random_uuid();
    insert into auth.users(id) values(person);
    insert into public.profiles(id,full_name,email) values(person,'Test','test'||person||'@example.invalid');
    insert into public.patients(id,user_id,carelink_id,identity_hash)
      values(patient,person,'TEST-'||i,sha256(uuid_send(person)));
    if i=1 then first_patient := patient; end if;
    insert into public.access_sessions(doctor_user_id,patient_id,type,context_type,context_id,
      scope,started_at,expires_at,ended_at)
      values(pg_temp.uid(3),case when i=2 then first_patient else patient end,'emergency','hospital',
        pg_temp.uid(30),'summary',case when i=3 then now()-interval '61 minutes' else now() end,now()+interval '10 minutes',now());
    assert (select count(*) from public.security_flags where user_id=pg_temp.uid(3)
      and kind='patient_volume')=(case when i>=11 then 1 else 0 end);
  end loop;
  assert (select count(*) from public.audit_logs where action='security.flagged')=3;
  assert not exists(select from public.audit_logs where metadata::text like '%192.0.2.%');
end $$;
rollback to activity_test;

-- A confirmed main admin may provision only a verified account at an approved workplace.
insert into auth.users(id,email,email_confirmed_at) values
  (pg_temp.uid(80),'staff@example.invalid',now()),(pg_temp.uid(81),'pending@example.invalid',null);
insert into auth.sessions(id,user_id) values(pg_temp.uid(205),pg_temp.uid(5));
set local role authenticated;
do $$ begin
  perform pg_temp.claims(4);
  begin
    perform public.provision_org_user('hospital',pg_temp.uid(30),'staff@example.invalid');
    raise exception 'Hospital admin provisioned staff';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(5);
  assert not has_function_privilege('authenticated','public.a_confirm_suspension(uuid,uuid,uuid)','EXECUTE');
  begin
    perform public.provision_org_user('hospital',pg_temp.uid(30),'pending@example.invalid');
    raise exception 'Unconfirmed identity';
  exception when raise_exception then assert sqlerrm='NOT_VERIFIED',sqlerrm; end;
  begin
    perform public.provision_org_user('laboratory',pg_temp.uid(72),'staff@example.invalid');
    raise exception 'Suspended lab';
  exception when raise_exception then assert sqlerrm='NOT_VERIFIED',sqlerrm; end;
  assert public.provision_org_user('hospital',pg_temp.uid(30),' STAFF@example.invalid ')->>'id'=pg_temp.uid(80)::text;
  perform public.provision_org_user('laboratory',pg_temp.uid(32),'staff@example.invalid');
  begin
    perform public.provision_org_user('laboratory',pg_temp.uid(32),'staff@example.invalid');
    raise exception 'Duplicate assignment';
  exception when raise_exception then assert sqlerrm='DUPLICATE_ACTIVE_REQUEST',sqlerrm; end;
  begin
    perform public.set_account_status(pg_temp.uid(2),'suspended','Test');
    raise exception 'Suspension without confirmation';
  exception when raise_exception then assert sqlerrm='REAUTH_REQUIRED',sqlerrm; end;
end $$;
reset role;
do $$ begin
  assert exists(select from role_assignments where user_id=pg_temp.uid(80) and role='hospital_admin' and hospital_id=pg_temp.uid(30));
  assert exists(select from role_assignments where user_id=pg_temp.uid(80) and role='lab_staff' and laboratory_id=pg_temp.uid(32));
end $$;
set local role service_role;
do $$ declare a jsonb;
begin
  a := public.a_begin_login('demo5@carelink.invalid','admin','main_admin');
  assert public.a_finish_login((a->>'attempt')::uuid,pg_temp.uid(5),pg_temp.uid(205))->>'ok'='true';
  perform public.a_confirm_suspension(pg_temp.uid(105),pg_temp.uid(205),pg_temp.uid(2));
end $$;
reset role;
set local role authenticated;
do $$ begin
  perform pg_temp.claims(5);
  begin
    perform public.set_account_status(pg_temp.uid(1),'suspended','Wrong target');
    raise exception 'Changed target';
  exception when raise_exception then assert sqlerrm='REAUTH_REQUIRED',sqlerrm; end;
  perform public.set_account_status(pg_temp.uid(2),'suspended','Test');
  perform public.set_account_status(pg_temp.uid(2),'active','Restored');
  begin
    perform public.set_account_status(pg_temp.uid(2),'suspended','Replay');
    raise exception 'Reused confirmation';
  exception when raise_exception then assert sqlerrm='REAUTH_REQUIRED',sqlerrm; end;
  perform pg_temp.claims(2);
  assert (select count(*) from public.profiles)=0, 'Reactivated old login';
end $$;
reset role;
update public.doctor_hospital_affiliations set status='suspended' where doctor_id=pg_temp.uid(33);
update carelink_private.logins set expires_at=now()-interval '1 second' where user_id=pg_temp.uid(1);
update public.profiles set account_status='suspended' where id=pg_temp.uid(2);
delete from auth.sessions where user_id=pg_temp.uid(6);
set local role authenticated;
do $$
declare i int;
begin
  foreach i in array array[1,2,3,6] loop
    perform pg_temp.claims(i);
    assert (select count(*) from public.profiles) = 0;
  end loop;
  perform pg_temp.claims(4);
  perform public.a_end_login();
  assert (select count(*) from public.profiles) = 0;
  perform pg_temp.claims(5);
  assert public.verify_audit_chain(null,null)->>'intact'='true';
end $$;
reset role;
-- Deliberate tamper by the test owner only, rolled back with the whole test.
update public.audit_logs set metadata='{"modified":true}' where chain_position =
  (select min(chain_position) from public.audit_logs);
set local role authenticated;
do $$ begin
  assert public.verify_audit_chain(null,null)->>'intact'='false';
end $$;
reset role;
rollback;
