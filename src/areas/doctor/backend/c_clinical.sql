-- C clinical migration draft. Do not apply before A/B contracts and review.
-- Fictional prescription demonstration only, NOT a clinical checker.
begin;
do $$
begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
    or to_regprocedure('public.c_demo_allergy_tags(uuid)') is null
    or to_regprocedure('public.c_clinical_write_record(uuid,text,jsonb,jsonb)') is null
    or to_regprocedure('public.c_clinical_visible_record(uuid)') is null
    or to_regprocedure('public.c_clinical_stop_record(uuid,text)') is null
    or to_regprocedure('public.c_clinical_report_target(uuid)') is null
    or to_regprocedure('public.c_clinical_mark_reviewed(uuid,uuid)') is null
    or to_regprocedure('public.c_clinical_event(text,jsonb)') is null then
    raise exception 'Approved A/B clinical bridges required';
  end if;
end $$;
create table public.formulary (
  id uuid primary key default gen_random_uuid(),
  drug_key text not null unique, label text not null, demo_class text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- Minimal sample fixture. No real dose recommendations or clinically validated data.
insert into public.formulary(drug_key,label,demo_class) values
 ('amoxicillin','Amoxicillin (demo)','demo-penicillin-class'),
 ('ampicillin','Ampicillin (demo)','demo-penicillin-class'),
 ('co-amoxiclav','Co-amoxiclav (demo)','demo-penicillin-class'),
 ('sample-other','Sample medication (fictional)','demo-other-class');
create table public.prescriptions (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null, prescriber_user_id uuid not null, workplace_id uuid not null,
 record_id uuid not null unique, drug_id uuid not null references public.formulary(id),
 details jsonb not null, status text not null default 'active' check(status in ('active','stopped')),
 override_reason text, stop_reason text, stopped_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check ((status='stopped')=(stop_reason is not null and stopped_at is not null))
);
create index c_rx_patient_status on public.prescriptions(patient_id,status);
create table public.report_reviews (
 id uuid primary key default gen_random_uuid(), source_record_id uuid not null,
 review_record_id uuid not null unique, patient_id uuid not null,
 reviewer_user_id uuid not null, remarks text not null check(length(btrim(remarks)) between 1 and 4000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(source_record_id,reviewer_user_id)
);
alter table public.formulary enable row level security;
alter table public.prescriptions enable row level security;
alter table public.report_reviews enable row level security;
revoke all on public.formulary,public.prescriptions,public.report_reviews from public,anon,authenticated;

create function public.c_clinical_actor(p uuid, permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb := public.c_clinical_context(p,permission);
begin
  if p is null or a is null or coalesce(a->>'allowed','false')<>'true'
    or coalesce(a->>'userId','')='' or coalesce(a->>'patientId','')<>p::text
    or not coalesce(a->>'role'='doctor' or (permission='medications_read' and a->>'role'='patient'),false)
    or (a->>'role'='doctor' and (coalesce(a->>'workplaceId','')='' or coalesce(a->>'sessionId','')='')) then
    raise exception 'FORBIDDEN'; end if;
  return a;
end $$;

create function public.c_sample_warnings(p uuid, drug_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare tags jsonb; sample_class text;
begin
  -- B must return NULL unless both demo deployment and patient are explicitly
  -- allowlisted fictional fixtures. Do not infer real allergies here.
  tags := public.c_demo_allergy_tags(p);
  if tags is null or jsonb_typeof(tags)<>'array' then raise exception 'DEMO_ONLY'; end if;
  select f.demo_class into sample_class from public.formulary f where f.drug_key=$2;
  if not found then raise exception 'VALIDATION_FAILED'; end if;
  if tags ? 'demo-penicillin-allergy' and sample_class='demo-penicillin-class' then
    return jsonb_build_array(jsonb_build_object(
      'code','DEMO_ALLERGY_MATCH','severity','severe',
      'message','Fictional demo allergy match. Review the sample warning before continuing.'));
  end if;
  return '[]'::jsonb;
end $$;

create function public.check_prescription_safety(patient_id uuid,drug text,dose text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb := public.c_clinical_actor($1,'clinical_write'); w jsonb;
begin
  if coalesce(length(btrim($3)),0) not between 1 and 100 then raise exception 'VALIDATION_FAILED'; end if;
  w := public.c_sample_warnings($1,$2);
  perform public.c_clinical_event('prescription.safety_checked',jsonb_build_object('patientId',$1));
  return w;
end $$;

create function public.create_prescription(patient_id uuid,payload jsonb,override_reason text default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
 a jsonb := public.c_clinical_actor($1,'clinical_write');
 w jsonb; d public.formulary; rec uuid; r public.prescriptions; clean jsonb;
 k text; parsed_date date;
begin
  if payload is null or jsonb_typeof(payload)<>'object' then raise exception 'VALIDATION_FAILED'; end if;
  foreach k in array array['drug','strength','dose','route','frequency','duration','startDate'] loop
    if coalesce(jsonb_typeof(payload->k),'')<>'string' or coalesce(length(btrim(payload->>k)),0) not between 1 and 100 then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  if coalesce(length(btrim(payload->>'instructions')),0)>2000 or coalesce(length(btrim($3)),0)>1000 then raise exception 'VALIDATION_FAILED'; end if;
  if payload->>'startDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'VALIDATION_FAILED'; end if;
  begin
    parsed_date := (payload->>'startDate')::date;
    if to_char(parsed_date,'YYYY-MM-DD')<>payload->>'startDate' then raise exception 'VALIDATION_FAILED'; end if;
  exception when invalid_datetime_format or datetime_field_overflow then raise exception 'VALIDATION_FAILED'; end;
  -- Serialize checks and saves for the same patient to prevent concurrent duplicate bypass.
  perform pg_advisory_xact_lock(hashtextextended('c-rx:'||$1::text,0));
  a := public.c_clinical_actor($1,'clinical_write');
  -- Re-check at save on the server, not just at the UI check.
  w := public.c_sample_warnings($1,payload->>'drug');
  if exists(select 1 from jsonb_array_elements(w) x where x->>'severity'='severe')
    and coalesce(length(btrim($3)),0)<15 then raise exception 'OVERRIDE_REQUIRED'; end if;
  select * into strict d from public.formulary f where f.drug_key=payload->>'drug';
  clean := jsonb_build_object('drug',d.label,'drugKey',d.drug_key,'strength',btrim(payload->>'strength'),
    'dose',btrim(payload->>'dose'),'route',btrim(payload->>'route'),'frequency',btrim(payload->>'frequency'),
    'duration',btrim(payload->>'duration'),'startDate',parsed_date,'instructions',coalesce(btrim(payload->>'instructions'),''),
    'status','active','fictionalDemo',true);
  -- B owns record source, visibility and versioning. A supplies authoritative context.
  rec := public.c_clinical_write_record($1,'prescription',clean,a);
  if rec is null then raise exception 'RECORD_NOT_CONFIRMED'; end if;
  insert into public.prescriptions(patient_id,prescriber_user_id,workplace_id,record_id,drug_id,details,override_reason)
    values($1,(a->>'userId')::uuid,(a->>'workplaceId')::uuid,rec,d.id,clean,
      case when jsonb_array_length(w)>0 then nullif(btrim($3),'') else null end) returning * into r;
  perform public.c_clinical_event('prescription.created',jsonb_build_object('prescriptionId',r.id,'recordId',rec,'patientId',$1));
  if jsonb_array_length(w)>0 then
    perform public.c_clinical_event('prescription.override',jsonb_build_object('prescriptionId',r.id,'patientId',$1,'reason',r.override_reason));
  end if;
  return jsonb_build_object('id',r.id,'status',r.status);
end $$;

create function public.get_active_medications(patient_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb := public.c_clinical_actor($1,'medications_read'); result jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'drug',r.details->>'drug','strength',r.details->>'strength',
    'dose',r.details->>'dose','route',r.details->>'route','frequency',r.details->>'frequency','status',r.status,
    'canStop',a->>'role'='doctor' and r.prescriber_user_id::text=a->>'userId') order by r.created_at desc),'[]'::jsonb)
    into result from public.prescriptions r where r.patient_id=$1 and r.status='active'
      and coalesce(public.c_clinical_visible_record(r.record_id),false);
  perform public.c_clinical_event('prescription.active_list_read',jsonb_build_object('patientId',$1));
  return result;
end $$;

create function public.stop_prescription(id uuid,reason text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare r public.prescriptions; a jsonb;
begin
  select * into r from public.prescriptions p where p.id=$1 for update;
  if not found then raise exception 'FORBIDDEN'; end if;
  a := public.c_clinical_actor(r.patient_id,'clinical_write');
  if r.prescriber_user_id::text<>a->>'userId' or not coalesce(public.c_clinical_visible_record(r.record_id),false) then raise exception 'FORBIDDEN'; end if;
  if r.status<>'active' then raise exception 'INVALID_TRANSITION'; end if;
  if coalesce(length(btrim($2)),0) not between 1 and 1000 then raise exception 'VALIDATION_FAILED'; end if;
  if public.c_demo_allergy_tags(r.patient_id) is null then raise exception 'DEMO_ONLY'; end if;
  -- B bridge must append/update the canonical version without losing history.
  perform public.c_clinical_stop_record(r.record_id,btrim($2));
  update public.prescriptions p set status='stopped',stop_reason=btrim($2),stopped_at=clock_timestamp(),updated_at=clock_timestamp()
    where p.id=$1 returning * into r;
  perform public.c_clinical_event('prescription.stopped',jsonb_build_object('prescriptionId',r.id,'recordId',r.record_id,'patientId',r.patient_id));
  return jsonb_build_object('id',r.id,'status',r.status);
end $$;

create function public.create_report_review(record_id uuid,remarks text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare target jsonb; p uuid; a jsonb; rec uuid; review public.report_reviews;
begin
  -- B resolves only active, authorized shared reports or report uploads, and
  -- must check current session/visibility. Never read arbitrary original bytes.
  target := public.c_clinical_report_target($1);
  if target is null or coalesce(target->>'eligible','false')<>'true' or coalesce(target->>'patientId','')='' then raise exception 'FORBIDDEN'; end if;
  p := (target->>'patientId')::uuid;
  a := public.c_clinical_actor(p,'clinical_write');
  if coalesce(length(btrim($2)),0) not between 1 and 4000 then raise exception 'VALIDATION_FAILED'; end if;
  if exists(select 1 from public.report_reviews x where x.source_record_id=$1 and x.reviewer_user_id::text=a->>'userId') then raise exception 'INVALID_TRANSITION'; end if;
  rec := public.c_clinical_write_record(p,'report_review',jsonb_build_object('sourceRecordId',$1,'remarks',btrim($2)),a);
  if rec is null then raise exception 'RECORD_NOT_CONFIRMED'; end if;
  insert into public.report_reviews(source_record_id,review_record_id,patient_id,reviewer_user_id,remarks)
    values($1,rec,p,(a->>'userId')::uuid,btrim($2)) returning * into review;
  -- Update review metadata only, never original source, file or payload.
  perform public.c_clinical_mark_reviewed($1,rec);
  perform public.c_clinical_event('report.reviewed',jsonb_build_object('sourceRecordId',$1,'reviewRecordId',rec,'patientId',p));
  return jsonb_build_object('id',review.id,'recordId',rec);
exception when unique_violation then raise exception 'INVALID_TRANSITION';
end $$;

revoke all on function public.c_clinical_actor(uuid,text),public.c_sample_warnings(uuid,text) from public,anon,authenticated;
revoke all on function public.check_prescription_safety(uuid,text,text),public.create_prescription(uuid,jsonb,text),
 public.get_active_medications(uuid),public.stop_prescription(uuid,text),public.create_report_review(uuid,text) from public,anon,authenticated;
grant execute on function public.check_prescription_safety(uuid,text,text),public.create_prescription(uuid,jsonb,text),
 public.get_active_medications(uuid),public.stop_prescription(uuid,text),public.create_report_review(uuid,text) to authenticated;
commit;
