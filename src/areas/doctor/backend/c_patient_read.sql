-- Module C proposed read/summary migration. Apply only after approved A/B bridges.
-- No new patient record store, no direct access to B tables, no service key in UI.
begin;
do $$ begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
    or to_regprocedure('public.c_clinical_visible_record(uuid)') is null
    or to_regprocedure('public.c_clinical_event(text,jsonb)') is null
    or to_regprocedure('public.c_doctor_shared_details(uuid,uuid,uuid)') is null
  then raise exception 'Approved A/B patient read bridges required'; end if;
end $$;
-- Store only identity/scope metadata and content digest, never a duplicate chart.
create table public.c_summary_previews (
  id uuid primary key default gen_random_uuid(), user_id uuid not null,
  patient_id uuid not null, session_id uuid not null, workplace_id uuid not null,
  fingerprint bytea not null check(octet_length(fingerprint)=32),
  generated_at timestamptz not null, expires_at timestamptz not null,
  exported_at timestamptz, check(expires_at>generated_at)
);
create index c_summary_preview_expiry on public.c_summary_previews(expires_at);
alter table public.c_summary_previews enable row level security;
revoke all on public.c_summary_previews from public,anon,authenticated,service_role;

-- A must derive context from the signed-in account; client sends only selected IDs.
create function public.c_patient_read_scope(p uuid,s uuid,permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb; expiry timestamptz;
begin
  if p is null or s is null or permission not in ('chart_read','report_read','medical_summary_preview','medical_summary_export') then raise exception 'FORBIDDEN'; end if;
  a := public.c_clinical_context(p,permission);
  if a is null or a->>'allowed' is distinct from 'true' or a->>'role' is distinct from 'doctor'
    or a->>'active' is distinct from 'true' or a->>'routeType' is distinct from 'appointment'
    or a->>'patientId' is distinct from p::text or a->>'sessionId' is distinct from s::text
    or nullif(a->>'userId','') is null or nullif(a->>'workplaceId','') is null
    or nullif(a->>'patientLabel','') is null or nullif(a->>'maskedRef','') is null
    or nullif(a->>'visit','') is null then raise exception 'FORBIDDEN'; end if;
  -- Reject malformed context, including unbounded expiry.
  expiry := (a->>'expiresAt')::timestamptz;
  if expiry is null or not isfinite(expiry) or expiry<=clock_timestamp() then raise exception 'FORBIDDEN'; end if;
  perform (a->>'userId')::uuid,(a->>'workplaceId')::uuid;
  return a;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'FORBIDDEN';
end $$;

create function public.c_patient_read_snapshot(p uuid,s uuid,permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb; latest jsonb; raw jsonb; d jsonb; r jsonb; f jsonb; fact_list jsonb;
  route jsonb; clean jsonb := '[]'::jsonb; records jsonb := '[]'::jsonb;
  rid uuid; seen uuid[] := array[]::uuid[];
begin
  a := public.c_patient_read_scope(p,s,permission);
  -- B must return a COMPLETE single authorized snapshot, not a raw table or partial page.
  raw := public.c_doctor_shared_details(p,s,(a->>'workplaceId')::uuid);
  if raw is null or jsonb_typeof(raw)<>'array' then raise exception 'RECORDS_UNAVAILABLE'; end if;
  for d in select x from jsonb_array_elements(raw) x order by x#>>'{record,date}',x#>>'{record,id}' loop
    r := d->'record';
    if jsonb_typeof(r) is distinct from 'object' or r->>'patientId' is distinct from p::text
      or r->>'sessionId' is distinct from s::text or r->>'visibility' is distinct from 'shared'
      or r->>'status' is distinct from 'active'
      or coalesce(r->>'kind','') not in ('consultation','diagnosis','prescription','lab','upload')
      or coalesce(r->>'source','') not in ('hospital_verified','clinic_verified','lab_submitted','patient_uploaded')
      or jsonb_typeof(r->'title') is distinct from 'string' or jsonb_typeof(r->'date') is distinct from 'string'
      or (r ? 'bodyRegion' and jsonb_typeof(r->'bodyRegion') not in ('string','null'))
      or length(coalesce(r->>'bodyRegion',''))>100
      or jsonb_typeof(d->'facts') is distinct from 'array' then raise exception 'RECORDS_UNAVAILABLE'; end if;
    rid := (r->>'id')::uuid;
    if rid is null or rid=any(seen) or not coalesce(public.c_clinical_visible_record(rid),false) then raise exception 'RECORDS_UNAVAILABLE'; end if;
    seen := array_append(seen,rid);
    -- Rebuild a strict allowlist: never forward extra fields or private file references.
    r := jsonb_build_object('id',rid,'patientId',p,'sessionId',s,'title',r->>'title','date',r->>'date',
      'kind',r->>'kind','source',r->>'source','visibility','shared','status','active','reviewed',coalesce(r->'reviewed'='true'::jsonb,false),'bodyRegion',nullif(btrim(r->>'bodyRegion'),''));
    fact_list := '[]'::jsonb;
    for f in select x from jsonb_array_elements(d->'facts') x loop
      if coalesce(f->>'section','') not in ('history','conditions','currentMedications','previousMedications','allergies','consultations','laboratory','notes','uploads')
        or jsonb_typeof(f->'text') is distinct from 'string' then raise exception 'RECORDS_UNAVAILABLE'; end if;
      fact_list := fact_list||jsonb_build_array(jsonb_build_object('section',f->>'section','text',f->>'text'));
    end loop;
    records := records||jsonb_build_array(r);
    clean := clean||jsonb_build_array(jsonb_build_object('record',r,'facts',fact_list));
  end loop;
  latest := public.c_patient_read_scope(p,s,permission);
  if latest->>'userId' is distinct from a->>'userId' or latest->>'workplaceId' is distinct from a->>'workplaceId' then raise exception 'FORBIDDEN'; end if;
  route := jsonb_build_object('id',s,'patientId',p,'workplaceId',latest->>'workplaceId','label',latest->>'patientLabel',
    'maskedRef',latest->>'maskedRef','visit',latest->>'visit','expiresAt',latest->>'expiresAt','active',true);
  return jsonb_build_object('route',route,'records',records,'details',clean,'userId',latest->>'userId');
exception when invalid_text_representation then raise exception 'RECORDS_UNAVAILABLE';
end $$;

-- Deterministic server document. Exact facts only; no AI or inferred medication status.
create function public.c_medical_summary_document(snapshot jsonb,generated timestamptz) returns jsonb
language plpgsql stable set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
declare sections jsonb := '[]'::jsonb; entries jsonb; d jsonb; f jsonb; r jsonb; key text; heading text; fallback text; source text; item text;
begin
  for key,heading in select * from (values
    ('history','Medical history'),('conditions','Diagnoses and health conditions'),('currentMedications','Current medications'),
    ('previousMedications','Previous medications'),('allergies','Known allergies'),('consultations','Previous consultations'),
    ('laboratory','Laboratory reports and results'),('notes','Clinical notes'),('uploads','Patient uploads')) v loop
    entries := '[]'::jsonb;
    for d in select x from jsonb_array_elements(snapshot->'details') x loop
      r:=d->'record';
      source:=case r->>'source' when 'hospital_verified' then 'Hospital verified' when 'clinic_verified' then 'Clinic verified' when 'lab_submitted' then 'Lab submitted' when 'patient_uploaded' then 'Patient uploaded' end;
      fallback:=case r->>'kind' when 'consultation' then 'consultations' when 'diagnosis' then 'conditions' when 'lab' then 'laboratory' when 'upload' then 'uploads' end;
      for f in select x from jsonb_array_elements(d->'facts') x where x->>'section'=key and btrim(x->>'text')<>'' loop
        entries:=entries||jsonb_build_array(jsonb_build_object('text',f->>'text','source',source,'recordTitle',r->>'title','date',r->>'date'));
      end loop;
      item:=null;
      if fallback=key and not exists(select 1 from jsonb_array_elements(d->'facts') x where x->>'section'=key and btrim(x->>'text')<>'') then
        item:='Record available; details: No information available.';
      end if;
      if key='notes' and r->>'kind'='prescription' and not exists(select 1 from jsonb_array_elements(d->'facts') x where x->>'section' in ('currentMedications','previousMedications') and btrim(x->>'text')<>'') then
        item:='Medication record available; current/previous status: No information available.';
      end if;
      if item is not null then entries:=entries||jsonb_build_array(jsonb_build_object('text',item,'source',source,'recordTitle',r->>'title','date',r->>'date')); end if;
    end loop;
    sections:=sections||jsonb_build_array(jsonb_build_object('key',key,'title',heading,'entries',entries));
  end loop;
  return jsonb_build_object('patientName',snapshot#>>'{route,label}','maskedRef',snapshot#>>'{route,maskedRef}','generatedAt',generated,'sections',sections);
end $$;

create function public.c_get_patient_chart(patient_id uuid,session_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare v jsonb;
begin
  v:=public.c_patient_read_snapshot($1,$2,'chart_read');
  perform public.c_clinical_event('patient.chart_read',jsonb_build_object('patientId',$1,'sessionId',$2));
  return jsonb_build_object('route',v->'route','records',v->'records','severeAllergy',null);
end $$;
create function public.c_get_record_detail(patient_id uuid,session_id uuid,record_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare v jsonb; d jsonb;
begin
  v:=public.c_patient_read_snapshot($1,$2,'report_read');
  select x into d from jsonb_array_elements(v->'details') x where x#>>'{record,id}'=$3::text;
  if not found then raise exception 'FORBIDDEN'; end if;
  perform public.c_clinical_event('patient.record_read',jsonb_build_object('patientId',$1,'sessionId',$2,'recordId',$3));
  return d;
end $$;
create function public.c_prepare_medical_summary(patient_id uuid,session_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare v jsonb; doc jsonb; generated timestamptz; expiry timestamptz; rid uuid; who uuid;
begin
  v:=public.c_patient_read_snapshot($1,$2,'medical_summary_preview');
  generated:=clock_timestamp(); expiry:=least(generated+interval '5 minutes',(v#>>'{route,expiresAt}')::timestamptz);
  if expiry<=generated then raise exception 'FORBIDDEN'; end if;
  who:=(v->>'userId')::uuid;
  doc:=public.c_medical_summary_document(v,generated);
  -- Expire old metadata for this user; production maintenance can purge all expired rows.
  delete from public.c_summary_previews t where t.user_id=who and t.expires_at<=generated;
  insert into public.c_summary_previews(user_id,patient_id,session_id,workplace_id,fingerprint,generated_at,expires_at)
  values(who,$1,$2,(v#>>'{route,workplaceId}')::uuid,sha256(convert_to((v->'details')::text||((doc-'generatedAt')::text),'UTF8')),generated,expiry)
  returning id into rid;
  perform public.c_clinical_event('patient.summary_preview',jsonb_build_object('patientId',$1,'sessionId',$2,'previewId',rid,'recordCount',jsonb_array_length(v->'records')));
  return jsonb_build_object('previewId',rid,'expiresAt',expiry,'route',v->'route','summary',doc);
end $$;
create function public.c_authorize_medical_summary_download(preview_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare p public.c_summary_previews; v jsonb; a jsonb; doc jsonb; digest_now bytea;
begin
  select * into p from public.c_summary_previews t where t.id=$1 for update;
  if not found or p.expires_at<=clock_timestamp() or p.exported_at is not null then raise exception 'FORBIDDEN'; end if;
  a:=public.c_patient_read_scope(p.patient_id,p.session_id,'medical_summary_export');
  if a->>'userId' is distinct from p.user_id::text or a->>'workplaceId' is distinct from p.workplace_id::text then raise exception 'FORBIDDEN'; end if;
  v:=public.c_patient_read_snapshot(p.patient_id,p.session_id,'medical_summary_export');
  if v->>'userId' is distinct from p.user_id::text or v#>>'{route,workplaceId}' is distinct from p.workplace_id::text
    or p.expires_at<=clock_timestamp() or p.exported_at is not null then raise exception 'FORBIDDEN'; end if;
  doc:=public.c_medical_summary_document(v,p.generated_at);
  digest_now:=sha256(convert_to((v->'details')::text||((doc-'generatedAt')::text),'UTF8'));
  if digest_now<>p.fingerprint then raise exception 'SUMMARY_CHANGED'; end if;
  update public.c_summary_previews t set exported_at=clock_timestamp() where t.id=$1;
  -- Audit authorization, not proof that the browser wrote a file. No medical facts in the log.
  perform public.c_clinical_event('patient.summary_export_authorized',jsonb_build_object('patientId',p.patient_id,'sessionId',p.session_id,'previewId',p.id,'recordCount',jsonb_array_length(v->'records')));
  return jsonb_build_object('previewId',p.id,'expiresAt',p.expires_at,'route',v->'route','summary',doc);
end $$;
revoke all on function public.c_patient_read_scope(uuid,uuid,text),public.c_patient_read_snapshot(uuid,uuid,text),public.c_medical_summary_document(jsonb,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.c_get_patient_chart(uuid,uuid),public.c_get_record_detail(uuid,uuid,uuid),public.c_prepare_medical_summary(uuid,uuid),public.c_authorize_medical_summary_download(uuid) from public,anon,authenticated,service_role;
grant execute on function public.c_get_patient_chart(uuid,uuid),public.c_get_record_detail(uuid,uuid,uuid),public.c_prepare_medical_summary(uuid,uuid),public.c_authorize_medical_summary_download(uuid) to authenticated;
commit;
