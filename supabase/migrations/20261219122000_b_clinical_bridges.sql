-- B-owned clinical record bridges. Apply after A 20261219121500 and before C
-- 20261219123000. Every clinician path re-derives appointment scope from A.
begin;

do $b_require_a$
begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
     or to_regprocedure('public.c_clinical_event(text,jsonb)') is null
     or to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.has_doctor_privilege(uuid,public.context_type,uuid)') is null then
    raise exception 'Approved A clinical and audit bridges are required';
  end if;
end;
$b_require_a$;

-- An empty allowlist is deliberate. Only explicitly configured fictional
-- disposable-demo patients receive sample allergy tags; no patient profile is
-- interpreted as demo data and no real allergy is returned by this helper.
create table carelink_private.b_demo_allergy_allowlist (
  patient_id uuid primary key references public.patients(id) on delete cascade,
  allergy_tags jsonb not null check (jsonb_typeof(allergy_tags)='array'),
  created_at timestamptz not null default clock_timestamp()
);
alter table carelink_private.b_demo_allergy_allowlist enable row level security;
revoke all on carelink_private.b_demo_allergy_allowlist from public,anon,authenticated,service_role;

create function carelink_private.b_doctor_clinical_context(
  p_patient_id uuid,p_session_id uuid,p_workplace_id uuid,p_permission text
) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $b_ctx$
declare a jsonb; expiry timestamptz; doctor_id uuid; workplace_type public.context_type;
begin
  if p_patient_id is null or p_session_id is null or p_workplace_id is null
     or p_permission not in ('chart_read','report_read','clinical_write') then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  a := public.c_clinical_context(p_patient_id,p_permission);
  if a->>'allowed' is distinct from 'true' or a->>'role' is distinct from 'doctor'
     or a->>'patientId' is distinct from p_patient_id::text
     or a->>'sessionId' is distinct from p_session_id::text
     or a->>'workplaceId' is distinct from p_workplace_id::text
     or a->>'userId' is distinct from auth.uid()::text then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  if p_permission in ('chart_read','report_read') then
    if a->>'active' is distinct from 'true' or a->>'routeType' is distinct from 'appointment' then
      raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
    end if;
    begin
      expiry := (a->>'expiresAt')::timestamptz;
    exception when invalid_text_representation or datetime_field_overflow then
      raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
    end;
    if expiry is null or not isfinite(expiry) or expiry<=clock_timestamp() then
      raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
    end if;
  end if;
  select d.id,ra.context_type into doctor_id,workplace_type
    from public.doctors d
    join public.profiles p on p.id=d.user_id and p.account_status='active'
    join public.role_assignments ra on ra.user_id=d.user_id and ra.role='doctor'
      and ra.status='active' and ra.context_id=p_workplace_id
      and ra.context_type in ('hospital','clinic')
    where d.user_id=auth.uid()
      and public.has_doctor_privilege(d.id,ra.context_type,p_workplace_id)
    order by ra.context_type limit 1;
  if doctor_id is null then raise exception using errcode='42501',message='NOT_VERIFIED'; end if;
  return a||jsonb_build_object('doctorId',doctor_id,'workplaceType',workplace_type);
end;
$b_ctx$;
revoke all on function carelink_private.b_doctor_clinical_context(uuid,uuid,uuid,text)
  from public,anon,authenticated,service_role;

create function carelink_private.b_clinical_record_facts(p_type text,p_payload jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $b_facts$
declare section text; text_value text; fields text[]; labels text[]; i integer; result jsonb:='[]'::jsonb;
begin
  case p_type
    when 'consultation' then
      section:='consultations';
      fields:=array['chiefComplaint','findings','examination','assessment','plan'];
      labels:=array['Chief complaint','Findings','Examination','Assessment','Plan'];
    when 'diagnosis' then
      section:='conditions';
      fields:=array['name','icd10','description','remarks'];
      labels:=array['Diagnosis','ICD-10','Description','Remarks'];
    when 'prescription' then
      section:=case when p_payload->>'status'='stopped' then 'previousMedications' else 'currentMedications' end;
      fields:=array['drug','strength','dose','route','frequency','duration','instructions','stopReason'];
      labels:=array['Medication','Strength','Dose','Route','Frequency','Duration','Instructions','Stop reason'];
    when 'lab' then
      section:='laboratory'; fields:=array['testName','notes','description'];
      labels:=array['Test','Notes','Description'];
    when 'imaging' then
      section:='laboratory'; fields:=array['testName','description','notes'];
      labels:=array['Imaging','Description','Notes'];
    when 'review' then
      section:='notes'; fields:=array['remarks']; labels:=array['Report review'];
    else
      section:='uploads'; fields:=array['testName','description']; labels:=array['Test','Description'];
  end case;
  for i in 1..coalesce(array_length(fields,1),0) loop
    text_value:=nullif(btrim(p_payload->>fields[i]),'');
    if text_value is not null then
      if length(text_value)>4000 then raise exception 'RECORDS_UNAVAILABLE'; end if;
      result:=result||jsonb_build_array(jsonb_build_object('section',section,'text',labels[i]||': '||text_value));
    end if;
  end loop;
  return result;
end;
$b_facts$;
revoke all on function carelink_private.b_clinical_record_facts(text,jsonb)
  from public,anon,authenticated,service_role;

create function public.c_clinical_visible_record(p_record_id uuid)
returns boolean language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_visible$
declare r public.b_medical_records%rowtype; a jsonb;
begin
  select * into r from public.b_medical_records where id=p_record_id;
  if not found then return false; end if;
  a:=public.c_clinical_context(r.patient_id,'chart_read');
  perform carelink_private.b_doctor_clinical_context(r.patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'chart_read');
  return r.status='active' and r.visibility='shared';
end;
$b_visible$;

create function public.c_doctor_shared_details(p_patient_id uuid,p_session_id uuid,p_workplace_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_details$
declare result jsonb; a jsonb;
begin
  a:=carelink_private.b_doctor_clinical_context(p_patient_id,p_session_id,p_workplace_id,'chart_read');
  select coalesce(jsonb_agg(jsonb_build_object(
      'record',jsonb_build_object('id',r.id,'patientId',r.patient_id,'sessionId',p_session_id,
        'title',r.title,'date',to_char(r.event_date at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'kind',case when r.record_source='patient_uploaded' then 'upload' else r.record_type end,
        'source',r.record_source,'visibility',r.visibility,'status',r.status,
        'reviewed',r.review_status='reviewed_by_doctor','bodyRegion',r.body_region),
      'facts',carelink_private.b_clinical_record_facts(r.record_type,r.payload))
      order by r.event_date desc,r.id),'[]'::jsonb)
    into result
    from public.b_medical_records r
    where r.patient_id=p_patient_id and r.status='active' and r.visibility='shared'
      and r.record_type in ('consultation','diagnosis','prescription','lab')
      and r.record_source in ('hospital_verified','clinic_verified','lab_submitted','patient_uploaded');
  return result;
end;
$b_details$;

-- The existing typed B API has no session argument. Resolve the A appointment
-- session server-side and return only the patient's active shared timeline.
create function public.b_list_doctor_timeline(
  p_patient_id uuid,p_filters jsonb default '{}'::jsonb,p_page integer default 1
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_timeline$
declare a jsonb; total integer; items jsonb;
begin
  if jsonb_typeof(coalesce(p_filters,'{}'::jsonb))<>'object' or p_page<1 or p_page>10000 then
    raise exception using errcode='22023',message='INVALID_PAGE';
  end if;
  a:=public.c_clinical_context(p_patient_id,'chart_read');
  perform carelink_private.b_doctor_clinical_context(p_patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'chart_read');
  select count(*)::integer into total from public.b_medical_records r
    where r.patient_id=p_patient_id and r.status='active' and r.visibility='shared'
      and (p_filters->>'from' is null or r.event_date::date >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or r.event_date::date <= (p_filters->>'to')::date)
      and (p_filters->>'type' is null or r.record_type=p_filters->>'type')
      and (p_filters->>'doctorId' is null or r.author_user_id=(p_filters->>'doctorId')::uuid)
      and (p_filters->>'hospitalId' is null or (r.org_type='hospital' and r.org_id=(p_filters->>'hospitalId')::uuid))
      and (p_filters->>'labId' is null or (r.org_type='laboratory' and r.org_id=(p_filters->>'labId')::uuid))
      and (p_filters->>'episodeId' is null or r.episode_id=(p_filters->>'episodeId')::uuid)
      and (p_filters->>'bodyRegion' is null or r.body_region=p_filters->>'bodyRegion');
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'patientId',r.patient_id,
      'recordType',r.record_type,'recordSource',r.record_source,'reviewStatus',r.review_status,
      'visibility',r.visibility,'eventDate',r.event_date,'title',r.title,'provider',r.provider)
      order by r.event_date desc,r.id),'[]'::jsonb) into items
    from (select * from public.b_medical_records r
      where r.patient_id=p_patient_id and r.status='active' and r.visibility='shared'
        and (p_filters->>'from' is null or r.event_date::date >= (p_filters->>'from')::date)
        and (p_filters->>'to' is null or r.event_date::date <= (p_filters->>'to')::date)
        and (p_filters->>'type' is null or r.record_type=p_filters->>'type')
        and (p_filters->>'doctorId' is null or r.author_user_id=(p_filters->>'doctorId')::uuid)
        and (p_filters->>'hospitalId' is null or (r.org_type='hospital' and r.org_id=(p_filters->>'hospitalId')::uuid))
        and (p_filters->>'labId' is null or (r.org_type='laboratory' and r.org_id=(p_filters->>'labId')::uuid))
        and (p_filters->>'episodeId' is null or r.episode_id=(p_filters->>'episodeId')::uuid)
        and (p_filters->>'bodyRegion' is null or r.body_region=p_filters->>'bodyRegion')
      order by r.event_date desc,r.id limit 25 offset ((p_page-1)*25)) r;
  perform public.c_clinical_event('patient.chart_read',jsonb_build_object(
    'patientId',p_patient_id,'sessionId',a->'sessionId'));
  return jsonb_build_object('items',items,'total',total);
end;
$b_timeline$;

create function public.c_demo_allergy_tags(p_patient_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_demo$
declare a jsonb; tags jsonb;
begin
  a:=public.c_clinical_context(p_patient_id,'clinical_write');
  perform carelink_private.b_doctor_clinical_context(p_patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'clinical_write');
  select l.allergy_tags into tags from carelink_private.b_demo_allergy_allowlist l
    where l.patient_id=p_patient_id;
  return tags;
end;
$b_demo$;

create function public.c_clinical_write_record(p_patient_id uuid,p_type text,p_payload jsonb,p_context jsonb)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_write$
declare a jsonb; doctor_id uuid; role_context public.role_assignments%rowtype;
  record_type text; title_value text; event_at timestamptz:=clock_timestamp(); body_region_value text;
  record_id uuid; key text; value text; allowed_keys text[]; report_target jsonb;
begin
  if p_payload is null or jsonb_typeof(p_payload)<>'object'
     or p_type not in ('consultation','diagnosis','prescription','report_review') then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  if exists(select from jsonb_each(p_payload) e
      where e.key not in ('date','chiefComplaint','findings','examination','assessment','plan',
        'name','icd10','description','consultationId','bodyRegion','remarks',
        'drug','drugKey','strength','dose','route','frequency','duration','instructions',
        'startDate','status','fictionalDemo','sourceRecordId')
        or (e.key='fictionalDemo' and jsonb_typeof(e.value)<>'boolean')
        or (e.key<>'fictionalDemo' and jsonb_typeof(e.value)<>'string')) then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  a:=public.c_clinical_context(p_patient_id,'clinical_write');
  perform carelink_private.b_doctor_clinical_context(p_patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'clinical_write');
  if p_context is null or jsonb_typeof(p_context)<>'object'
     or p_context - array['type','id','userId','role','patientId','workplaceId','sessionId','allowed']<>'{}'::jsonb then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  if p_context ? 'sessionId' and (p_context->>'sessionId' is distinct from a->>'sessionId'
      or p_context->>'workplaceId' is distinct from a->>'workplaceId'
      or p_context->>'userId' is distinct from auth.uid()::text
      or p_context->>'patientId' is distinct from p_patient_id::text
      or p_context->>'role' is distinct from 'doctor'
      or p_context->>'allowed' is distinct from 'true') then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  elsif not (p_context ? 'sessionId') and (p_context->>'id' is distinct from a->>'workplaceId'
      or p_context->>'type' not in ('hospital','clinic')) then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  select * into role_context from public.role_assignments
    where user_id=auth.uid() and role='doctor' and status='active'
      and context_id=(a->>'workplaceId')::uuid and context_type in ('hospital','clinic') limit 1;
  select d.id into doctor_id from public.doctors d where d.user_id=auth.uid();
  if role_context.user_id is null or doctor_id is null
     or (p_context ? 'type' and p_context->>'type' is distinct from role_context.context_type::text)
     or not public.has_doctor_privilege(doctor_id,role_context.context_type,role_context.context_id) then
    raise exception using errcode='42501',message='NOT_VERIFIED';
  end if;
  case p_type
    when 'consultation' then
      allowed_keys:=array['date','chiefComplaint','findings','examination','assessment','plan'];
      record_type:='consultation'; title_value:='Consultation';
      if p_payload-array['date','chiefComplaint','findings','examination','assessment','plan']<>'{}'::jsonb
         or nullif(btrim(p_payload->>'date'),'') is null
         or nullif(btrim(p_payload->>'chiefComplaint'),'') is null then
        raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
      event_at:=((p_payload->>'date')::date)::timestamp at time zone 'UTC';
    when 'diagnosis' then
      allowed_keys:=array['date','name','icd10','description','consultationId','bodyRegion','remarks'];
      record_type:='diagnosis'; title_value:=left(btrim(coalesce(p_payload->>'name','')),200);
      if p_payload-array['date','name','icd10','description','consultationId','bodyRegion','remarks']<>'{}'::jsonb
         or nullif(btrim(p_payload->>'date'),'') is null
         or title_value='' then raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
      event_at:=((p_payload->>'date')::date)::timestamp at time zone 'UTC';
      body_region_value:=nullif(btrim(p_payload->>'bodyRegion'),'');
      if body_region_value is not null and length(body_region_value)>100 then
        raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
      if nullif(p_payload->>'consultationId','') is not null and not exists(
        select from public.b_medical_records c where c.id=(p_payload->>'consultationId')::uuid
          and c.patient_id=p_patient_id and c.record_type='consultation' and c.status='active'
          and c.visibility='shared') then raise exception using errcode='42501',message='FORBIDDEN'; end if;
    when 'prescription' then
      allowed_keys:=array['drug','drugKey','strength','dose','route','frequency','duration','instructions','startDate','status','fictionalDemo'];
      record_type:='prescription'; title_value:='Prescription: '||left(btrim(coalesce(p_payload->>'drug','')),180);
      if p_payload-array['drug','drugKey','strength','dose','route','frequency','duration','instructions','startDate','status','fictionalDemo']<>'{}'::jsonb
         or nullif(btrim(p_payload->>'drug'),'') is null or p_payload->>'fictionalDemo' is distinct from 'true' then
        raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
      event_at:=((p_payload->>'startDate')::date)::timestamp at time zone 'UTC';
    when 'report_review' then
      allowed_keys:=array['sourceRecordId','remarks']; record_type:='review'; title_value:='Report review';
      if p_payload-array['sourceRecordId','remarks']<>'{}'::jsonb
         or coalesce(length(btrim(p_payload->>'remarks')),0) not between 1 and 4000 then
        raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
      report_target:=public.c_clinical_report_target((p_payload->>'sourceRecordId')::uuid);
      if not coalesce((report_target->>'eligible')::boolean,false)
         or report_target->>'patientId' is distinct from p_patient_id::text
        then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  end case;
  foreach key in array allowed_keys loop
    value:=p_payload->>key;
    if value is not null and length(value)>4000 then raise exception using errcode='22023',message='VALIDATION_FAILED'; end if;
  end loop;
  insert into public.b_medical_records(patient_id,record_type,record_source,review_status,visibility,
      event_date,title,provider,payload,author_user_id,org_type,org_id,body_region)
    values(p_patient_id,record_type,
      case role_context.context_type when 'hospital' then 'hospital_verified' else 'clinic_verified' end,
      case when record_type in ('lab','imaging') then 'unreviewed' else null end,
      'shared',event_at,title_value,'',p_payload,auth.uid(),role_context.context_type,role_context.context_id,body_region_value)
    returning id into record_id;
  insert into public.b_record_versions(record_id,version,payload,changed_by,reason)
    values(record_id,1,p_payload,auth.uid(),'Initial clinical record');
  if p_type in ('consultation','diagnosis') then
    perform public.log_audit('clinical.record_created','medical_record',record_id,
      jsonb_build_object('recordType',record_type,'patientId',p_patient_id),auth.uid(),'doctor');
  end if;
  return record_id;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
  raise exception using errcode='22023',message='VALIDATION_FAILED';
end;
$b_write$;

create function public.create_medical_record(patient_id uuid,type text,payload jsonb,ctx jsonb)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_create$
declare record_id uuid;
begin
  if type not in ('consultation','diagnosis') then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  record_id:=public.c_clinical_write_record(patient_id,type,payload,ctx);
  return jsonb_build_object('id',record_id);
end;
$b_create$;

create function public.c_clinical_stop_record(p_record_id uuid,p_reason text)
returns void language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_stop$
declare r public.b_medical_records%rowtype; a jsonb; next_version integer; next_payload jsonb;
begin
  select * into r from public.b_medical_records where id=p_record_id for update;
  if not found or r.record_type<>'prescription' or r.status<>'active'
     or r.visibility<>'shared' or r.author_user_id<>auth.uid()
     or nullif(btrim(p_reason),'') is null or length(p_reason)>1000 then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  a:=public.c_clinical_context(r.patient_id,'clinical_write');
  perform carelink_private.b_doctor_clinical_context(r.patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'clinical_write');
  next_version:=r.current_version+1;
  next_payload:=r.payload||jsonb_build_object('status','stopped','stopReason',btrim(p_reason),
    'stoppedAt',clock_timestamp());
  insert into public.b_record_versions(record_id,version,payload,changed_by,reason)
    values(r.id,next_version,next_payload,auth.uid(),btrim(p_reason));
  update public.b_medical_records set payload=next_payload,current_version=next_version,updated_at=clock_timestamp()
    where id=r.id and current_version=r.current_version;
  if not found then raise exception using errcode='40001',message='RECORD_CHANGED'; end if;
end;
$b_stop$;

create function public.c_clinical_report_target(p_record_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_report$
declare r public.b_medical_records%rowtype; a jsonb; eligible boolean:=false;
begin
  select * into r from public.b_medical_records where id=p_record_id for share;
  if not found or r.status<>'active' or r.visibility<>'shared' or r.record_type not in ('lab','imaging') then
    return jsonb_build_object('eligible',false);
  end if;
  a:=public.c_clinical_context(r.patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(r.patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'report_read');
  if r.record_source='lab_submitted' then
    select exists(select from public.b_report_submissions s where s.medical_record_id=r.id
      and s.patient_id=r.patient_id and s.status='accepted' and s.purge_completed_at is null)
      into eligible;
  elsif r.record_source='patient_uploaded' then
    eligible:=exists(select from public.b_record_attachments f where f.record_id=r.id);
  end if;
  return jsonb_build_object('eligible',eligible,'patientId',case when eligible then r.patient_id else null end);
end;
$b_report$;

create function public.c_clinical_mark_reviewed(p_source_record_id uuid,p_review_record_id uuid)
returns void language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_reviewed$
declare source_row public.b_medical_records%rowtype; review_row public.b_medical_records%rowtype;
  a jsonb; target jsonb;
begin
  select * into source_row from public.b_medical_records where id=p_source_record_id for update;
  select * into review_row from public.b_medical_records where id=p_review_record_id for share;
  if not found or source_row.id is null or source_row.patient_id<>review_row.patient_id
     or review_row.record_type<>'review' or review_row.status<>'active'
     or review_row.visibility<>'shared' or review_row.author_user_id<>auth.uid()
     or review_row.payload->>'sourceRecordId' is distinct from source_row.id::text then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  a:=public.c_clinical_context(source_row.patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(source_row.patient_id,(a->>'sessionId')::uuid,
    (a->>'workplaceId')::uuid,'report_read');
  target:=public.c_clinical_report_target(source_row.id);
  if target->>'eligible' is distinct from 'true' then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  update public.b_medical_records set review_status='reviewed_by_doctor',updated_at=clock_timestamp()
    where id=source_row.id and status='active' and visibility='shared';
  if not found then raise exception using errcode='40001',message='RECORD_CHANGED'; end if;
end;
$b_reviewed$;

revoke all on function public.c_clinical_visible_record(uuid),
  public.c_doctor_shared_details(uuid,uuid,uuid),
  public.c_demo_allergy_tags(uuid),
  public.c_clinical_write_record(uuid,text,jsonb,jsonb),
  public.c_clinical_stop_record(uuid,text),
  public.c_clinical_report_target(uuid),
  public.c_clinical_mark_reviewed(uuid,uuid)
  from public,anon,authenticated,service_role;
revoke all on function public.b_list_doctor_timeline(uuid,jsonb,integer),
  public.create_medical_record(uuid,text,jsonb,jsonb) from public,anon,service_role;
grant execute on function public.b_list_doctor_timeline(uuid,jsonb,integer),
  public.create_medical_record(uuid,text,jsonb,jsonb) to authenticated;
commit;
