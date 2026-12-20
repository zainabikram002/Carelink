-- TEST ONLY. Never execute against a shared Supabase database.
do $$ begin
 if current_database()<>'carelink_c_test' then raise exception 'Disposable test database required'; end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema c_test;
revoke all on schema c_test from public;
create table c_test.providers (data jsonb not null);
create table c_test.events (action text, payload jsonb);
create table c_test.notifications (appointment_id uuid, patient_id uuid, kind text, primary key(appointment_id,kind));
create table c_test.doctor_notifications(appointment_id uuid,doctor_id uuid,location_id uuid,kind text,
 primary key(doctor_id,location_id,appointment_id,kind));
create table c_test.sessions (appointment_id uuid primary key, active boolean not null default true);
create table c_test.records (id uuid primary key default gen_random_uuid(),patient_id uuid,kind text,content jsonb,shared boolean default true, reviewed uuid, stopped boolean default false);
create function public.c_booking_context() returns jsonb language sql stable as $$
 select nullif(current_setting('c_test.actor',true),'')::jsonb
$$;
create function public.c_bookable_providers() returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(data),'[]') from c_test.providers
$$;
create function public.c_booking_event(action text,payload jsonb) returns void language plpgsql as $$
begin
 insert into c_test.events values(action,payload);
 if action in ('appointment.cancelled','appointment.completed','appointment.no_show') then
   update c_test.sessions set active=false where appointment_id=(payload->>'appointmentId')::uuid;
 end if;
 if action='appointment.cancelled' then
   insert into c_test.notifications values((payload->>'appointmentId')::uuid,(payload->>'patientId')::uuid,action);
 end if;
 -- TEST-ONLY notification writer: A's real service must implement this contract.
 if action in ('appointment.booked','appointment.cancelled') then
   if payload->>'actorRole' is distinct from public.c_booking_context()->>'role' then raise exception 'TEST_ACTOR_MISMATCH'; end if;
   if payload->>'actorRole' in ('patient','hospital_admin') and not (payload ? 'rescheduledTo') then
     insert into c_test.doctor_notifications values((payload->>'appointmentId')::uuid,(payload->>'doctorId')::uuid,
       (payload->>'locationId')::uuid,case when payload ? 'rescheduledFrom' then 'appointment.rescheduled' else action end)
       on conflict do nothing;
   end if;
 end if;
 if (current_setting('c_test.fail_event',true)='yes' or (current_setting('c_test.fail_event',true)='booked' and action='appointment.booked')) then raise exception 'TEST_EVENT_FAILURE'; end if;
end $$;
create function public.c_clinical_context(p uuid, permission text) returns jsonb language sql stable as $$
 select a || jsonb_build_object('allowed',coalesce((a->>'active')::boolean,false) and a->>'patientId'=p::text
 and (a->>'role'='patient' and permission='medications_read' or a->>'role'='doctor' and a->>'sessionId' is not null))
 from (select public.c_booking_context() a) q
$$;
create function public.c_demo_allergy_tags(p uuid) returns jsonb language sql stable as $$
 select case when p='00000000-0000-4000-8000-000000000001'::uuid then '["demo-penicillin-allergy"]'::jsonb end
$$;
create function public.c_clinical_write_record(p uuid,k text,body jsonb,a jsonb) returns uuid language sql as $$
 insert into c_test.records(patient_id,kind,content) values(p,k,body) returning id
$$;
create function public.c_clinical_visible_record(r uuid) returns boolean language sql stable as $$
 select exists(select 1 from c_test.records where id=r and shared and patient_id::text=public.c_booking_context()->>'patientId')
$$;
create function public.c_clinical_stop_record(r uuid,reason text) returns void language sql as $$
 update c_test.records set stopped=true where id=r
$$;
create function public.c_clinical_report_target(r uuid) returns jsonb language sql stable as $$
 select jsonb_build_object('patientId',patient_id,'eligible',shared and kind='lab_report')
 from c_test.records where id=r
$$;
create function public.c_clinical_mark_reviewed(r uuid,review uuid) returns void language sql as $$
 update c_test.records set reviewed=review where id=r
$$;
create function public.c_clinical_event(action text,payload jsonb) returns void language sql as $$
 select public.c_booking_event(action,payload)
$$;
create function public.c_prepare_doctor_registration(payload jsonb) returns jsonb language sql as $$
 select case when payload->>'enrollmentId'='00000000-0000-4000-8000-000000000010' then jsonb_build_object(
 'doctorId','00000000-0000-4000-8000-000000000011','licenceStatus','pending',
 'affiliationStatus',case when payload->>'workplace'='hospital' then 'pending' else 'not_requested' end) end
$$;
revoke all on function public.c_booking_context(),public.c_bookable_providers(),public.c_booking_event(text,jsonb),
 public.c_clinical_context(uuid,text),public.c_demo_allergy_tags(uuid),public.c_clinical_write_record(uuid,text,jsonb,jsonb),
 public.c_clinical_visible_record(uuid),public.c_clinical_stop_record(uuid,text),public.c_clinical_report_target(uuid),
 public.c_clinical_mark_reviewed(uuid,uuid),public.c_clinical_event(text,jsonb),public.c_prepare_doctor_registration(jsonb)
 from public,anon,authenticated,service_role;

-- TEST-ONLY shared-record read bridge. A and B own the production implementation.
create table c_test.read_records(id uuid primary key, patient_id uuid, shared boolean, status text,
 kind text, source text, title text, record_date text, facts jsonb, body_region text);
create or replace function public.c_clinical_context(p uuid, permission text) returns jsonb language sql stable as $$
 select a || jsonb_build_object('allowed',coalesce((a->>'active')::boolean,false) and a->>'patientId'=p::text
 and (a->>'role'='patient' and permission='medications_read' or a->>'role'='doctor' and a->>'sessionId' is not null)
 and (permission not in ('chart_read','report_read','medical_summary_preview','medical_summary_export') or
 (a->>'workplaceId'='00000000-0000-4000-8000-000000000005' and a->>'sessionId'='00000000-0000-4000-8000-000000000008'
 and coalesce(a->>'readAllowed','true')='true' and (permission<>'medical_summary_export' or coalesce(a->>'exportAllowed','true')='true'))))
 from (select public.c_booking_context() a) q
$$;
create or replace function public.c_clinical_visible_record(r uuid) returns boolean language sql stable as $$
 select exists(select 1 from c_test.records where id=r and shared and patient_id::text=public.c_booking_context()->>'patientId')
 or exists(select 1 from c_test.read_records where id=r and shared and status='active' and patient_id::text=public.c_booking_context()->>'patientId')
$$;
create function public.c_doctor_shared_details(p uuid,s uuid,w uuid) returns jsonb language sql stable as $$
 select coalesce(jsonb_agg(jsonb_build_object('record',jsonb_build_object('id',r.id,'patientId',r.patient_id,
 'sessionId',s,'visibility',case when r.shared then 'shared' else 'private' end,'status',r.status,
 'kind',r.kind,'source',r.source,'title',r.title,'date',r.record_date,'bodyRegion',r.body_region,'secret','MUST_NOT_RETURN'),'facts',r.facts)), '[]'::jsonb)
 from c_test.read_records r where r.patient_id=p and ((r.shared and r.status='active') or public.c_booking_context()->>'badProjection'='true')
$$;
revoke all on function public.c_doctor_shared_details(uuid,uuid,uuid) from public,anon,authenticated,service_role;
